/*
 * Inno Robot — minimal BLE firmware (ESP32, Arduino core).
 *
 * Advertises as "INNO-01" with the Nordic UART Service so the web page can connect
 * over Bluetooth Low Energy. Anything the page writes is echoed to the Serial Monitor,
 * and the robot answers "pong" to "ping".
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

BLEServer *server = nullptr;
BLECharacteristic *tx = nullptr;
bool connected = false;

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
    if (value == "ping" && tx) {
      tx->setValue("pong");
      tx->notify();
    }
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
  delay(1000);
}
