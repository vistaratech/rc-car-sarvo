# 🏎️ RC Car — ESP32-C3 Super Mini

A WiFi-controlled RC car using two continuous-rotation servo motors and an
ESP32-C3 Super Mini.  No motor driver board required — the servos have their
own internal controllers.

---

## 📦 Components

| Part | Qty | Notes |
|------|-----|-------|
| ESP32-C3 Super Mini | 1 | V1801 or similar |
| Continuous Rotation Servo | 2 | With built-in driver board |
| Battery Pack | 1 | 4.8 – 6 V (4× AA or 1S LiPo + BEC) |
| Car Chassis | 1 | With wheels attached to servos |
| Jumper Wires | ~6 | For connections |

---

## 🔌 Wiring Diagram

```
                    ┌──────────────────┐
                    │  ESP32-C3 Super  │
                    │      Mini        │
                    │                  │
  Left Servo ──────│ GPIO 2     3.3V  │
  Signal (Orange)  │                  │
                   │ GPIO 3     GND ──│──── Common GND ─┐
  Right Servo ─────│ Signal           │                  │
  (Orange)         │                  │                  │
                   │ 5V / VIN ────────│── Battery +      │
                    └──────────────────┘                  │
                                                         │
    ┌─────────────────────────────────────────────────────┘
    │
    │   ┌───────────────┐        ┌───────────────┐
    ├───│  LEFT SERVO   │        │  RIGHT SERVO  │───┐
    │   │               │        │               │   │
    │   │ Brown → GND   │        │ Brown → GND ──│───┤
    │   │ Red   → Batt+ │        │ Red   → Batt+ │   │
    │   │ Orange→ GPIO2 │        │ Orange→ GPIO3 │   │
    │   └───────────────┘        └───────────────┘   │
    │                                                │
    └────────────────── Common GND ──────────────────┘
```

### Servo Wire Colors (typical)

| Wire | Color | Connects to |
|------|-------|-------------|
| Signal | Orange / White | ESP32 GPIO pin |
| VCC | Red | Battery **+** (4.8–6 V) |
| GND | Brown / Black | Common ground |

> **⚠️ Important:** Connect ESP32 GND and Servo GND together (common ground).
> Power the servos directly from the battery — **not** from the ESP32's 3.3 V pin.

---

## 🛠️ Software Setup

### 1. Install Arduino IDE
Download from [arduino.cc](https://www.arduino.cc/en/software).

### 2. Add ESP32 Board Support
1. Open **File → Preferences**
2. Add this URL to *Additional Board Manager URLs*:
   ```
   https://raw.githubusercontent.com/espressif/arduino-esp32/gh-pages/package_esp32_index.json
   ```
3. Go to **Tools → Board → Board Manager**
4. Search for **esp32** and install **esp32 by Espressif Systems**

### 3. Install the ESP32Servo Library
1. Go to **Tools → Manage Libraries…**
2. Search for **ESP32Servo**
3. Install **ESP32Servo** by Kevin Harrington

### 4. Select the Board
- **Board:** `ESP32C3 Dev Module`
- **USB CDC On Boot:** `Enabled`
- **Port:** Select the COM port for your ESP32

### 5. Upload
1. Open `rc_car/rc_car.ino`
2. Click **Upload** (→ button)
3. Wait for "Done uploading"

---

## 🎮 How to Use

1. **Power on** the ESP32 (via USB or battery)
2. On your phone or laptop, connect to WiFi:
   - **SSID:** `RC-Car`
   - **Password:** `12345678`
3. Open a browser and go to:
   ```
   http://192.168.4.1
   ```
4. Use the on-screen **D-pad** to drive!

### Controls

| Input | Action |
|-------|--------|
| ▲ / W / Arrow Up | Forward |
| ▼ / S / Arrow Down | Backward |
| ◄ / A / Arrow Left | Pivot Left |
| ► / D / Arrow Right | Pivot Right |
| STOP / Space | Emergency Stop |
| Speed Slider | Adjust speed 10–100% |

> **Safety:** If the connection drops, the car automatically stops
> after 600 ms (no runaway car!).

---

## 🔧 Troubleshooting

### A wheel spins the wrong way

The servo direction depends on how it's physically mounted. In the sketch,
flip the sign of the corresponding direction multiplier:

```cpp
const int LEFT_MOTOR_DIR  =  1;   // change to -1 if reversed
const int RIGHT_MOTOR_DIR = -1;   // change to  1 if reversed
```

### Both wheels spin but car goes in circles

One motor direction is wrong. Flip **one** of the `_DIR` constants above.

### Servos vibrate / buzz at "stop"

Your servo's true stop point may not be exactly 1500 µs.  Adjust:

```cpp
const int SERVO_STOP = 1500;   // try 1490–1510
```

### Can't find WiFi network "RC-Car"

- Make sure the ESP32 is powered and the blue LED is on
- The AP password must be **≥ 8 characters**
- Try moving closer to the car

### Web page won't load

- Make sure you're connected to the **RC-Car** WiFi (not your home router)
- Browse to **http://192.168.4.1** (not https)
- Try clearing the browser cache or using incognito mode

---

## 📐 How It Works

### Differential Drive (Tank Steering)

With two independently driven wheels, turning is achieved by spinning the
wheels at different speeds or in opposite directions:

| Command | Left Motor | Right Motor | Result |
|---------|-----------|-------------|--------|
| Forward | + speed | + speed | Straight ahead |
| Backward | − speed | − speed | Straight back |
| Left | − speed | + speed | Pivot left (on the spot) |
| Right | + speed | − speed | Pivot right (on the spot) |
| Stop | 0 | 0 | Halt |

### Continuous Rotation Servos

Unlike standard servos (0–180°), continuous rotation servos spin freely:

- **1500 µs** → Stop
- **1000 µs** → Full speed clockwise
- **2000 µs** → Full speed counter-clockwise

The speed slider controls how far the pulse deviates from 1500 µs.

---

## 📡 Version 2 — Bluetooth Low Energy (BLE)

A redesigned version that uses **Bluetooth** instead of WiFi, with a premium
**TypeScript web app** featuring a virtual joystick controller.

### Advantages over WiFi

- **Lower power** — BLE uses much less battery than WiFi
- **Simpler pairing** — no need to switch WiFi networks
- **Proportional control** — virtual joystick gives analog speed + 8-way direction
- **Premium UI** — dark-themed cockpit design with live telemetry

### BLE Firmware Setup

1. Open `rc_car_ble/rc_car_ble.ino` in Arduino IDE
2. Install **ESP32Servo** library (same as WiFi version)
3. Board: **ESP32C3 Dev Module**, USB CDC On Boot: **Enabled**
4. Upload the sketch

> The wiring is identical to the WiFi version (GPIO 2 & 3 for servos).

### Web App Setup

```bash
cd rc-car-controller
npm install
npm run dev
```

This starts a local dev server at `http://localhost:5173/`.

### How to Use

1. **Power on** the ESP32 — built-in LED will blink (advertising)
2. Open **Chrome** on your phone or laptop
3. Go to `http://localhost:5173/`
4. Click **Connect** — select "RC-Car" from the Bluetooth picker
5. **Drag the joystick** to drive!

### Controls

| Input | Action |
|-------|--------|
| Joystick drag | Direction + proportional speed |
| Joystick release | Auto-stop (springs back to centre) |
| EMERGENCY STOP button | Immediate stop |
| Space bar (desktop) | Emergency stop |

### Browser Compatibility

| Browser | Desktop | Android | iOS |
|---------|---------|---------|-----|
| Chrome | ✅ | ✅ | ❌ |
| Edge | ✅ | ✅ | ❌ |
| Firefox | ❌ | ❌ | ❌ |
| Safari | ❌ | — | ❌ |

> Web Bluetooth API is required. Currently only Chrome/Edge support it.

### BLE Protocol

The web app sends 3-byte commands to a BLE characteristic:

| Byte | Purpose | Values |
|------|---------|--------|
| 0 | Direction | 0=stop, 1=fwd, 2=back, 3=left, 4=right, 5–8=diagonals |
| 1 | Speed | 0–255 |
| 2 | Reserved | 0 |

---

## 📄 License

This project is open source. Use it, modify it, share it — have fun! 🚗💨
