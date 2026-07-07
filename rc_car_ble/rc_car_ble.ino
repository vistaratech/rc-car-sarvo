/*
 * ============================================================
 *  RC Car BLE Controller — ESP32-C3 Super Mini
 * ============================================================
 *
 *  Bluetooth Low Energy (BLE) version.
 *  Receives motor commands from a Web Bluetooth client
 *  (phone browser or laptop) and drives two continuous-
 *  rotation servos in differential-drive configuration.
 *
 *  BLE Protocol
 *  ------------
 *    Service  UUID: 4fafc201-1fb5-459e-8fcc-c5c9c331914b
 *    Motor    UUID: beb5483e-36e1-4688-b7f5-ea07361b26a8
 *
 *    Write 3 bytes to the Motor characteristic:
 *      Byte 0 — Direction  (0=stop 1=fwd 2=back 3=left 4=right
 *                            5=fwd-left 6=fwd-right
 *                            7=back-left 8=back-right)
 *      Byte 1 — Speed      (0–255, mapped to servo offset)
 *      Byte 2 — Reserved   (0)
 *
 *  Wiring
 *  ------
 *    Left  Servo Signal → GPIO 2
 *    Right Servo Signal → GPIO 3
 *    Servo VCC          → Battery + (4.8–6 V)
 *    All GND            → Common ground
 *
 *  Library
 *  -------
 *    ESP32Servo — install via Arduino Library Manager
 *
 * ============================================================
 */

#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>
#include <ESP32Servo.h>

// ======================== CONFIG ============================

// BLE
#define BLE_DEVICE_NAME "RC-Car"
#define SERVICE_UUID    "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define MOTOR_CHAR_UUID "beb5483e-36e1-4688-b7f5-ea07361b26a8"

// Servo GPIO pins
const int LEFT_SERVO_PIN  = 2;
const int RIGHT_SERVO_PIN = 3;

// Built-in LED (ESP32-C3 Super Mini → GPIO 8, active LOW)
const int LED_PIN = 8;

// Servo calibration (microseconds)
const int SERVO_STOP       = 1500;
const int SERVO_MAX_OFFSET = 500;

// Direction multipliers — flip sign if a wheel is reversed
const int LEFT_MOTOR_DIR  =  1;
const int RIGHT_MOTOR_DIR = -1;   // mirrored mount

// Safety
const unsigned long SAFETY_TIMEOUT_MS = 600;

// Direction constants
enum Direction : uint8_t {
  DIR_STOP       = 0,
  DIR_FORWARD    = 1,
  DIR_BACKWARD   = 2,
  DIR_LEFT       = 3,
  DIR_RIGHT      = 4,
  DIR_FWD_LEFT   = 5,
  DIR_FWD_RIGHT  = 6,
  DIR_BACK_LEFT  = 7,
  DIR_BACK_RIGHT = 8
};

// =============================================================

Servo leftServo;
Servo rightServo;

bool          deviceConnected = false;
bool          motorsActive    = false;
unsigned long lastCmdTime     = 0;

BLECharacteristic *pMotorChar = nullptr;

// ==================== MOTOR HELPERS ==========================

void stopMotors() {
  leftServo.writeMicroseconds(SERVO_STOP);
  rightServo.writeMicroseconds(SERVO_STOP);
  motorsActive = false;
}

void setMotors(int leftSpd, int rightSpd) {
  int l = constrain(leftSpd,  -SERVO_MAX_OFFSET, SERVO_MAX_OFFSET);
  int r = constrain(rightSpd, -SERVO_MAX_OFFSET, SERVO_MAX_OFFSET);
  leftServo.writeMicroseconds(SERVO_STOP  + l * LEFT_MOTOR_DIR);
  rightServo.writeMicroseconds(SERVO_STOP + r * RIGHT_MOTOR_DIR);
  motorsActive = true;
}

void processCommand(uint8_t direction, uint8_t speedByte) {
  lastCmdTime = millis();
  int spd  = map(speedByte, 0, 255, 0, SERVO_MAX_OFFSET);
  int half = spd / 2;   // reduced speed for the inside wheel on curves

  switch (direction) {
    case DIR_STOP:       stopMotors();                break;
    case DIR_FORWARD:    setMotors( spd,   spd);      break;
    case DIR_BACKWARD:   setMotors(-spd,  -spd);      break;
    case DIR_LEFT:       setMotors(-spd,   spd);      break;
    case DIR_RIGHT:      setMotors( spd,  -spd);      break;
    case DIR_FWD_LEFT:   setMotors( half,  spd);      break;
    case DIR_FWD_RIGHT:  setMotors( spd,   half);     break;
    case DIR_BACK_LEFT:  setMotors(-half, -spd);      break;
    case DIR_BACK_RIGHT: setMotors(-spd,  -half);     break;
    default:             stopMotors();                break;
  }
}

// =================== BLE CALLBACKS ===========================

class ServerCB : public BLEServerCallbacks {
  void onConnect(BLEServer *pServer) override {
    deviceConnected = true;
    Serial.println(F("[BLE] Client connected"));
  }

  void onDisconnect(BLEServer *pServer) override {
    deviceConnected = false;
    stopMotors();
    Serial.println(F("[BLE] Disconnected — motors stopped"));
    // Restart advertising so the client can reconnect
    BLEDevice::startAdvertising();
    Serial.println(F("[BLE] Advertising restarted"));
  }
};

class MotorCharCB : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *pChar) override {
    String val = pChar->getValue();
    if (val.length() >= 2) {
      processCommand((uint8_t)val[0], (uint8_t)val[1]);
    }
  }
};

// ======================== SETUP ==============================

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println(F("\n======= RC Car BLE Controller ======="));

  // LED
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, HIGH);   // OFF (active-low)

  // Servos
  leftServo.attach(LEFT_SERVO_PIN);
  rightServo.attach(RIGHT_SERVO_PIN);
  stopMotors();
  Serial.println(F("[OK] Servos initialised (stopped)"));

  // BLE init
  BLEDevice::init(BLE_DEVICE_NAME);
  BLEServer *pServer = BLEDevice::createServer();
  pServer->setCallbacks(new ServerCB());

  BLEService *pService = pServer->createService(SERVICE_UUID);

  pMotorChar = pService->createCharacteristic(
    MOTOR_CHAR_UUID,
    BLECharacteristic::PROPERTY_WRITE |
    BLECharacteristic::PROPERTY_WRITE_NR
  );
  pMotorChar->setCallbacks(new MotorCharCB());

  pService->start();

  // Start advertising
  BLEAdvertising *pAdv = BLEDevice::getAdvertising();
  pAdv->addServiceUUID(SERVICE_UUID);
  pAdv->setScanResponse(true);
  BLEDevice::startAdvertising();

  Serial.println(F("[OK] BLE advertising as \"RC-Car\""));
  Serial.println(F("=====================================\n"));
}

// ======================== LOOP ===============================

void loop() {
  // Safety timeout
  if (motorsActive && millis() - lastCmdTime > SAFETY_TIMEOUT_MS) {
    stopMotors();
    Serial.println(F("[SAFETY] Motors stopped — timeout"));
  }

  // LED indicator: blink = advertising, solid = connected
  if (deviceConnected) {
    digitalWrite(LED_PIN, LOW);                       // ON (active-low)
  } else {
    digitalWrite(LED_PIN, (millis() / 500) % 2);      // blink
  }

  delay(10);
}
