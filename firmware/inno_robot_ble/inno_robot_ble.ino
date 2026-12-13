/*
 * Inno Robot — BLE firmware (ESP32, Arduino core) + Data Structures.
 *
 * Advertises as "INNO-01" with the Nordic UART Service so the web page can connect
 * over Bluetooth Low Energy.
 *
 * Data structures used:
 *   1) Struct          -> Command (one command received from the page)
 *   2) Circular Queue  -> CommandQueue (FIFO): BLE callback pushes, loop() pops
 *   3) Stack (LIFO)    -> MoveStack: remembers the moves so "undo" can reverse them
 *
 * Commands (sent from the page):
 *   ping   -> robot answers "pong"
 *   F / B  -> forward / backward
 *   L / R  -> left / right
 *   S      -> stop
 *   undo   -> reverse the last move (pops the stack)
 *   status -> number of stored moves
 *
 * Board: any ESP32 (ESP32-WROOM / DevKit). Uses only the built-in BLE library.
 */
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#define DEVICE_NAME  "INNO-01"
#define SERVICE_UUID "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
#define RX_UUID      "6e400002-b5a3-f393-e0a9-e50e24dcca9e"  // page -> robot
#define TX_UUID      "6e400003-b5a3-f393-e0a9-e50e24dcca9e"  // robot -> page

// ───────────────────────── 1) Struct ─────────────────────────
struct Command {
  char text[24];
};

// ───────────────────── 2) Circular Queue (FIFO) ──────────────────
// Single producer (BLE callback) / single consumer (loop), so no lock is needed.
template <size_t N>
class CommandQueue {
 public:
  bool push(const Command &c) {
    size_t next = (tail + 1) % N;
    if (next == head) return false;  // full
    buf[tail] = c;
    tail = next;
    return true;
  }
  bool pop(Command &out) {
    if (head == tail) return false;  // empty
    out = buf[head];
    head = (head + 1) % N;
    return true;
  }
  bool isEmpty() const { return head == tail; }

 private:
  Command buf[N];
  volatile size_t head = 0;
  volatile size_t tail = 0;
};

// ───────────────────────── 3) Stack (LIFO) ─────────────────────────
template <size_t N>
class MoveStack {
 public:
  bool push(char m) {
    if (top >= (int)N) return false;  // full
    data[++top] = m;
    return true;
  }
  bool pop(char &m) {
    if (top < 0) return false;  // empty
    m = data[top--];
    return true;
  }
  int size() const { return top + 1; }

 private:
  char data[N];
  int top = -1;
};

CommandQueue<16> commandQueue;
MoveStack<32> moveStack;

BLEServer *server = nullptr;
BLECharacteristic *tx = nullptr;
bool connected = false;

void reply(const String &msg) {
  Serial.printf("[robot] %s\n", msg.c_str());
  if (tx && connected) {
    tx->setValue(msg.c_str());
    tx->notify();
  }
}

char opposite(char m) {
  switch (m) {
    case 'F': return 'B';
    case 'B': return 'F';
    case 'L': return 'R';
    case 'R': return 'L';
    default:  return 'S';
  }
}

// Placeholder: put the real motor code here.
void doMove(char m) {
  Serial.printf("[motor] move %c\n", m);
}

void handleCommand(const String &cmd) {
  if (cmd == "ping") {
    reply("pong");
  } else if (cmd == "F" || cmd == "B" || cmd == "L" || cmd == "R") {
    char m = cmd[0];
    if (moveStack.push(m)) {
      doMove(m);
      reply("ok " + cmd);
    } else {
      reply("error: move history full");
    }
  } else if (cmd == "S") {
    doMove('S');
    reply("stopped");
  } else if (cmd == "undo") {
    char last;
    if (moveStack.pop(last)) {
      doMove(opposite(last));
      reply(String("undo ") + last);
    } else {
      reply("nothing to undo");
    }
  } else if (cmd == "status") {
    reply("moves stored: " + String(moveStack.size()));
  } else {
    reply("unknown command");
  }
}

class ServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *) override {
    connected = true;
    Serial.println("[ble] connected");
  }
  void onDisconnect(BLEServer *s) override {
    connected = false;
    Serial.println("[ble] disconnected — advertising again");
    s->startAdvertising();
  }
};

class RxCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    String value = c->getValue();
    value.trim();
    if (value.length() == 0) return;
    Serial.printf("[ble] rx: %s\n", value.c_str());

    Command cmd;
    strncpy(cmd.text, value.c_str(), sizeof(cmd.text) - 1);
    cmd.text[sizeof(cmd.text) - 1] = '\0';
    if (!commandQueue.push(cmd)) Serial.println("[queue] full — command dropped");
  }
};

void setup() {
  Serial.begin(115200);
  BLEDevice::init(DEVICE_NAME);
  server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());

  BLEService *service = server->createService(SERVICE_UUID);
  tx = service->createCharacteristic(TX_UUID, BLECharacteristic::PROPERTY_NOTIFY);
  tx->addDescriptor(new BLE2902());
  BLECharacteristic *rx = service->createCharacteristic(RX_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  rx->setCallbacks(new RxCallbacks());
  service->start();

  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(SERVICE_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
  Serial.println("[ble] advertising as " DEVICE_NAME);
}

void loop() {
  Command cmd;
  while (commandQueue.pop(cmd)) {  // process queued commands in arrival order
    handleCommand(String(cmd.text));
  }
  delay(10);
}
