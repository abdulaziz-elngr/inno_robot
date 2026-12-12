"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Nordic UART Service — the usual BLE "serial" service on ESP32 boards. Optional: connecting works without it. */
export const ROBOT_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";

export type BluetoothStatus = "checking" | "unsupported" | "idle" | "connecting" | "connected";

type Handlers = {
  onConnected?: (name: string) => void;
  /** The robot went away on its own (out of range, powered off). */
  onLost?: () => void;
  /** The connection attempt failed (not just cancelled by the person). */
  onFailed?: (message: string) => void;
};

/** Web Bluetooth connection to the robot. Needs Chrome/Edge and a secure origin (https or localhost). */
export function useRobotBluetooth(handlers: Handlers = {}) {
  const [status, setStatus] = useState<BluetoothStatus>("checking");
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const deviceRef = useRef<BluetoothDevice | null>(null);
  const wantedDisconnect = useRef(false);
  const handlersRef = useRef(handlers);
  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    setStatus("bluetooth" in navigator ? "idle" : "unsupported");
  }, []);

  const onGattDisconnected = useCallback(() => {
    setStatus("idle");
    setDeviceName(null);
    if (!wantedDisconnect.current) handlersRef.current.onLost?.();
    wantedDisconnect.current = false;
  }, []);

  const connect = useCallback(async () => {
    if (!("bluetooth" in navigator)) return;
    setError(null);
    wantedDisconnect.current = false;
    try {
      const device = await navigator.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: [ROBOT_SERVICE_UUID],
      });
      setStatus("connecting");
      device.removeEventListener("gattserverdisconnected", onGattDisconnected);
      device.addEventListener("gattserverdisconnected", onGattDisconnected);
      deviceRef.current = device;
      const server = await device.gatt?.connect();
      if (!server?.connected) throw new Error("GATT connection failed");
      const name = device.name || "Robot";
      setDeviceName(name);
      setStatus("connected");
      handlersRef.current.onConnected?.(name);
    } catch (e) {
      setStatus("idle");
      setDeviceName(null);
      // NotFoundError = the person closed the device picker; that is not a failure.
      if (e instanceof DOMException && e.name === "NotFoundError") return;
      const message =
        e instanceof DOMException && e.name === "SecurityError"
          ? "البلوتوث محتاج رابط https أو localhost."
          : e instanceof DOMException && e.name === "NetworkError"
            ? "الروبوت مردّش. اتأكد إنه شغّال وقريب."
            : "معرفتش أتصل بالروبوت.";
      setError(message);
      handlersRef.current.onFailed?.(message);
    }
  }, [onGattDisconnected]);

  const disconnect = useCallback(() => {
    wantedDisconnect.current = true;
    const device = deviceRef.current;
    if (device?.gatt?.connected) device.gatt.disconnect();
    else onGattDisconnected();
  }, [onGattDisconnected]);

  useEffect(
    () => () => {
      const device = deviceRef.current;
      if (!device) return;
      device.removeEventListener("gattserverdisconnected", onGattDisconnected);
      if (device.gatt?.connected) device.gatt.disconnect();
    },
    [onGattDisconnected],
  );

  return { status, deviceName, error, connect, disconnect };
}
