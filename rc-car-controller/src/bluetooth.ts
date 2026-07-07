/**
 * bluetooth.ts — Web Bluetooth BLE manager for the RC Car.
 *
 * Handles scanning, connecting, disconnecting, and writing
 * motor commands to the ESP32-C3 BLE characteristic.
 */

// Must match the UUIDs in rc_car_ble.ino
const SERVICE_UUID    = '4fafc201-1fb5-459e-8fcc-c5c9c331914b';
const MOTOR_CHAR_UUID = 'beb5483e-36e1-4688-b7f5-ea07361b26a8';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected';
export type ConnectionListener = (state: ConnectionState, deviceName?: string) => void;

export class BLEManager {
  private device: BluetoothDevice | null = null;
  private characteristic: BluetoothRemoteGATTCharacteristic | null = null;
  private listeners: ConnectionListener[] = [];
  private _state: ConnectionState = 'disconnected';
  private writeQueue: Promise<void> = Promise.resolve();

  /* ---- public getters ---- */

  get state(): ConnectionState {
    return this._state;
  }

  get isConnected(): boolean {
    return this._state === 'connected';
  }

  get deviceName(): string {
    return this.device?.name ?? 'Unknown';
  }

  /* ---- event subscription ---- */

  onConnectionChange(listener: ConnectionListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter(l => l !== listener);
    };
  }

  private setState(state: ConnectionState): void {
    this._state = state;
    const name = this.device?.name;
    this.listeners.forEach(l => l(state, name));
  }

  /* ---- connect / disconnect ---- */

  /**
   * Opens the browser's BLE device picker, connects to the
   * selected device, and obtains the motor characteristic.
   * Must be called from a user-gesture handler (click/tap).
   */
  async connect(): Promise<boolean> {
    // Check Web Bluetooth support
    if (!navigator.bluetooth) {
      alert(
        'Web Bluetooth is not supported in this browser.\n' +
        'Please use Chrome or Edge on desktop or Android.'
      );
      return false;
    }

    this.setState('connecting');

    try {
      // Request device (shows browser picker)
      this.device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [SERVICE_UUID] }],
      });

      // Listen for unexpected disconnection
      this.device.addEventListener(
        'gattserverdisconnected',
        this.onDisconnected
      );

      // Connect to GATT server
      const server = await this.device.gatt!.connect();

      // Get our service
      const service = await server.getPrimaryService(SERVICE_UUID);

      // Get the motor-control characteristic
      this.characteristic = await service.getCharacteristic(MOTOR_CHAR_UUID);

      this.setState('connected');
      console.log(`[BLE] Connected to "${this.device.name}"`);
      return true;
    } catch (err) {
      console.warn('[BLE] Connection failed:', err);
      this.cleanup();
      this.setState('disconnected');
      return false;
    }
  }

  /** Gracefully disconnect from the device. */
  async disconnect(): Promise<void> {
    if (this.device?.gatt?.connected) {
      // Send a stop command before disconnecting
      await this.sendCommand(0, 0).catch(() => {});
      this.device.gatt.disconnect();
    }
    this.cleanup();
    this.setState('disconnected');
    console.log('[BLE] Disconnected');
  }

  /* ---- motor commands ---- */

  /**
   * Send a motor command to the ESP32.
   * @param direction  0=stop, 1=fwd, 2=back, 3=left, 4=right,
   *                   5=fwd-left, 6=fwd-right, 7=back-left, 8=back-right
   * @param speed      0–255
   */
  async sendCommand(direction: number, speed: number): Promise<void> {
    if (!this.characteristic) return;

    const data = new Uint8Array([
      direction & 0xff,
      speed & 0xff,
      0, // reserved
    ]);

    // Serialise writes to avoid GATT operation-in-progress errors
    this.writeQueue = this.writeQueue.then(async () => {
      try {
        await this.characteristic!.writeValueWithoutResponse(data);
      } catch {
        // Fallback to write-with-response
        try {
          await this.characteristic!.writeValue(data);
        } catch (e) {
          console.warn('[BLE] Write failed:', e);
        }
      }
    });

    return this.writeQueue;
  }

  /* ---- internals ---- */

  private onDisconnected = (): void => {
    console.log('[BLE] Device disconnected unexpectedly');
    this.cleanup();
    this.setState('disconnected');
  };

  private cleanup(): void {
    if (this.device) {
      this.device.removeEventListener(
        'gattserverdisconnected',
        this.onDisconnected
      );
    }
    this.characteristic = null;
    this.device = null;
    this.writeQueue = Promise.resolve();
  }
}
