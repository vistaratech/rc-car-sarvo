/*
 * ============================================================
 *  RC Car Controller — ESP32-C3 Super Mini
 * ============================================================
 *
 *  Drives two continuous-rotation servo motors in a
 *  differential-drive (tank-steer) configuration.
 *  The ESP32 creates its own WiFi Access Point and serves
 *  a mobile-friendly web remote control.
 *
 *  Hardware
 *  --------
 *    • ESP32-C3 Super Mini
 *    • 2× Continuous Rotation Servo Motors (built-in driver)
 *    • Battery pack (4.8 – 6 V for servos)
 *
 *  Wiring
 *  ------
 *    Left  Servo Signal (Orange/White) → GPIO 2
 *    Right Servo Signal (Orange/White) → GPIO 3
 *    Servo VCC   (Red)                 → Battery + (4.8-6 V)
 *    Servo GND   (Brown/Black)         → Common GND
 *    ESP32 VIN / 5 V                   → Battery + (or use USB)
 *    ESP32 GND                         → Common GND
 *
 *  Required Library
 *  ----------------
 *    ESP32Servo  — install via Arduino Library Manager
 *
 *  Usage
 *  -----
 *    1. Upload this sketch to the ESP32-C3 Super Mini.
 *    2. Connect your phone / laptop WiFi to "RC-Car" (pass: 12345678).
 *    3. Open a browser and go to  http://192.168.4.1
 *    4. Drive!
 *
 * ============================================================
 */

#include <WiFi.h>
#include <WebServer.h>
#include <ESP32Servo.h>

// ======================== CONFIG ============================

// WiFi Access Point credentials
const char *AP_SSID     = "RC-Car";
const char *AP_PASSWORD = "12345678";    // min 8 chars

// Servo signal GPIO pins
const int LEFT_SERVO_PIN  = 2;
const int RIGHT_SERVO_PIN = 3;

// Continuous-rotation servo calibration (microseconds)
//   1500 µs = stop  |  1000 µs = full CW  |  2000 µs = full CCW
const int SERVO_STOP       = 1500;
const int SERVO_MAX_OFFSET = 500;        // max speed offset

// Direction multipliers — flip the sign (1 ↔ -1) if a wheel
// spins the wrong way.  The two servos are usually mirror-
// mounted, so one of them needs to be inverted.
const int LEFT_MOTOR_DIR  =  1;
const int RIGHT_MOTOR_DIR = -1;

// Safety: stop motors if no command arrives within this window
const unsigned long SAFETY_TIMEOUT_MS = 600;

// =============================================================

Servo leftServo;
Servo rightServo;
WebServer server(80);

unsigned long lastCmdTime  = 0;
int           currentSpeed = 400;   // default offset (0-500)
bool          motorsActive = false;

// ======================== WEB UI =============================
// The entire HTML / CSS / JS controller is stored in flash.
// It is served as a single page when a client hits "/".

const char INDEX_HTML[] PROGMEM = R"rawliteral(
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport"
      content="width=device-width,initial-scale=1.0,maximum-scale=1.0,user-scalable=no">
<title>RC Car</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{
  height:100%;width:100%;overflow:hidden;
  touch-action:none;user-select:none;-webkit-user-select:none;
}
body{
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;
  background:#08080f;
  color:#c8d6e5;
  display:flex;flex-direction:column;
  align-items:center;justify-content:space-between;
  padding:24px 16px;
}
/* ambient background glow */
body::before{
  content:'';position:fixed;inset:0;
  background:
    radial-gradient(ellipse at 50% 0%,rgba(0,180,255,0.08) 0%,transparent 60%),
    radial-gradient(ellipse at 50% 100%,rgba(120,80,255,0.06) 0%,transparent 50%);
  pointer-events:none;z-index:0;
}

/* -------- header -------- */
.header{text-align:center;z-index:1}
.header h1{
  font-size:1.6rem;font-weight:800;letter-spacing:3px;
  background:linear-gradient(135deg,#00d4ff 0%,#7c5cfc 100%);
  -webkit-background-clip:text;-webkit-text-fill-color:transparent;
  background-clip:text;
}
.header .sub{
  font-size:0.72rem;color:#4a5a6a;margin-top:4px;
  letter-spacing:2px;text-transform:uppercase;
}
.status{
  display:inline-flex;align-items:center;gap:6px;
  margin-top:10px;font-size:0.78rem;color:#4ade80;
}
.status .dot{
  width:8px;height:8px;border-radius:50%;
  background:#4ade80;box-shadow:0 0 8px #4ade80;
  animation:pulse 2s ease-in-out infinite;
}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:0.35}}

/* -------- D-pad -------- */
.controls{z-index:1;display:flex;flex-direction:column;align-items:center;gap:24px}
.dpad{
  display:grid;
  grid-template-columns:repeat(3,82px);
  grid-template-rows:repeat(3,82px);
  gap:10px;
}
.btn{
  border:none;outline:none;cursor:pointer;
  border-radius:20px;
  display:flex;align-items:center;justify-content:center;
  font-size:28px;position:relative;overflow:hidden;
  transition:all 0.1s ease;
}
.btn::after{
  content:'';position:absolute;inset:0;border-radius:20px;
  opacity:0;transition:opacity 0.15s;
}
.dir-btn{
  background:rgba(0,180,255,0.06);
  border:1.5px solid rgba(0,180,255,0.18);
  color:#00d4ff;
  backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);
}
.dir-btn::after{
  background:radial-gradient(circle,rgba(0,200,255,0.35) 0%,transparent 70%);
}
.dir-btn.active{
  background:rgba(0,180,255,0.22);
  border-color:rgba(0,200,255,0.55);
  box-shadow:0 0 28px rgba(0,180,255,0.25),inset 0 0 12px rgba(0,180,255,0.08);
  transform:scale(0.92);
}
.dir-btn.active::after{opacity:1}

.stop-btn{
  background:rgba(255,55,75,0.08);
  border:1.5px solid rgba(255,55,75,0.22);
  color:#ff3c50;font-size:20px;font-weight:700;
}
.stop-btn::after{
  background:radial-gradient(circle,rgba(255,55,75,0.35) 0%,transparent 70%);
}
.stop-btn.active{
  background:rgba(255,55,75,0.25);
  border-color:rgba(255,55,75,0.55);
  box-shadow:0 0 28px rgba(255,55,75,0.25);
  transform:scale(0.92);
}
.stop-btn.active::after{opacity:1}

.empty{background:transparent!important;border:none!important;cursor:default}

/* -------- arrows -------- */
.arrow{width:30px;height:30px;fill:currentColor}

/* -------- speed slider -------- */
.speed-wrap{width:264px}
.speed-label{
  display:flex;justify-content:space-between;
  font-size:0.78rem;color:#4a5a6a;margin-bottom:10px;
  letter-spacing:1px;text-transform:uppercase;
}
.speed-label .val{color:#00d4ff;font-weight:700;font-size:0.88rem}
input[type=range]{
  -webkit-appearance:none;appearance:none;
  width:100%;height:5px;border-radius:3px;
  background:rgba(0,180,255,0.12);outline:none;
}
input[type=range]::-webkit-slider-thumb{
  -webkit-appearance:none;appearance:none;
  width:26px;height:26px;border-radius:50%;
  background:linear-gradient(135deg,#00d4ff,#7c5cfc);
  box-shadow:0 0 14px rgba(0,180,255,0.4);cursor:pointer;
}
input[type=range]::-moz-range-thumb{
  width:26px;height:26px;border-radius:50%;border:none;
  background:linear-gradient(135deg,#00d4ff,#7c5cfc);
  box-shadow:0 0 14px rgba(0,180,255,0.4);cursor:pointer;
}

/* -------- footer -------- */
.footer{text-align:center;z-index:1}
.footer p{font-size:0.7rem;color:#3a4a5a;letter-spacing:0.5px}
.footer .hint{font-size:0.62rem;color:#2a3545;margin-top:3px}

/* -------- responsive -------- */
@media(max-height:580px){
  body{padding:10px 12px}
  .dpad{grid-template-columns:repeat(3,64px);grid-template-rows:repeat(3,64px);gap:7px}
  .btn{border-radius:15px}
  .arrow{width:24px;height:24px}
  .speed-wrap{width:210px}
  .header h1{font-size:1.3rem}
}
@media(min-width:500px){
  .dpad{grid-template-columns:repeat(3,92px);grid-template-rows:repeat(3,92px);gap:12px}
  .speed-wrap{width:298px}
}
</style>
</head>
<body>

<!-- Header -->
<div class="header">
  <h1>&#127951; RC CAR</h1>
  <div class="sub">Remote Control</div>
  <div class="status"><span class="dot"></span> Connected</div>
</div>

<!-- Controls -->
<div class="controls">
  <!-- D-Pad -->
  <div class="dpad">
    <div class="btn empty"></div>
    <button class="btn dir-btn" data-dir="F" id="btn-F">
      <svg class="arrow" viewBox="0 0 24 24"><path d="M12 4l-8 8h5v8h6v-8h5z"/></svg>
    </button>
    <div class="btn empty"></div>

    <button class="btn dir-btn" data-dir="L" id="btn-L">
      <svg class="arrow" viewBox="0 0 24 24"><path d="M4 12l8-8v5h8v6h-8v5z"/></svg>
    </button>
    <button class="btn stop-btn" data-dir="S" id="btn-S">STOP</button>
    <button class="btn dir-btn" data-dir="R" id="btn-R">
      <svg class="arrow" viewBox="0 0 24 24"><path d="M20 12l-8-8v5H4v6h8v5z"/></svg>
    </button>

    <div class="btn empty"></div>
    <button class="btn dir-btn" data-dir="B" id="btn-B">
      <svg class="arrow" viewBox="0 0 24 24"><path d="M12 20l8-8h-5V4H9v8H4z"/></svg>
    </button>
    <div class="btn empty"></div>
  </div>

  <!-- Speed Slider -->
  <div class="speed-wrap">
    <div class="speed-label">
      <span>Speed</span>
      <span class="val" id="spd-val">80 %</span>
    </div>
    <input type="range" id="spd" min="10" max="100" value="80">
  </div>
</div>

<!-- Footer -->
<div class="footer">
  <p>WiFi: <b>RC-Car</b> &nbsp;&#8226;&nbsp; Pass: <b>12345678</b></p>
  <p class="hint">Desktop: Arrow keys / W A S D &nbsp;|&nbsp; Space = stop</p>
</div>

<script>
(function(){
  /* ---- state ---- */
  var speed    = 80;
  var active   = null;   // currently-held direction
  var hb       = null;   // heartbeat interval

  var slider   = document.getElementById('spd');
  var spdLabel = document.getElementById('spd-val');

  /* ---- helpers ---- */
  function send(d){
    var s = Math.round(speed * 5);          // 0-100 → 0-500 µs
    fetch('/cmd?d='+d+'&s='+s).catch(function(){});
  }

  function startDir(d){
    if(active===d) return;
    active=d; send(d);
    clearInterval(hb);
    hb=setInterval(function(){ send(d); },200); // heartbeat keeps safety timer alive
  }

  function stopAll(){
    active=null;
    clearInterval(hb); hb=null;
    send('S');
  }

  /* ---- button events (touch + mouse) ---- */
  document.querySelectorAll('.btn[data-dir]').forEach(function(btn){
    var dir=btn.getAttribute('data-dir');

    /* touch */
    btn.addEventListener('touchstart',function(e){
      e.preventDefault(); btn.classList.add('active');
      if(dir==='S') stopAll(); else startDir(dir);
      if(navigator.vibrate) navigator.vibrate(18);
    },{passive:false});

    btn.addEventListener('touchend',function(e){
      e.preventDefault(); btn.classList.remove('active');
      if(dir!=='S') stopAll();
    });
    btn.addEventListener('touchcancel',function(){
      btn.classList.remove('active');
      if(dir!=='S') stopAll();
    });

    /* mouse */
    btn.addEventListener('mousedown',function(e){
      e.preventDefault(); btn.classList.add('active');
      if(dir==='S') stopAll(); else startDir(dir);
    });
    btn.addEventListener('mouseup',function(){
      btn.classList.remove('active');
      if(dir!=='S') stopAll();
    });
    btn.addEventListener('mouseleave',function(){
      if(btn.classList.contains('active')){
        btn.classList.remove('active');
        if(dir!=='S') stopAll();
      }
    });
  });

  /* ---- speed slider ---- */
  slider.addEventListener('input',function(){
    speed=parseInt(this.value);
    spdLabel.textContent=speed+' %';
    if(active && active!=='S') send(active);
  });

  /* ---- keyboard (WASD / Arrows / Space) ---- */
  var kmap={
    ArrowUp:'F',   w:'F', W:'F',
    ArrowDown:'B', s:'B', S:'B',
    ArrowLeft:'L', a:'L', A:'L',
    ArrowRight:'R',d:'R', D:'R'
  };

  document.addEventListener('keydown',function(e){
    if(e.repeat) return;
    if(e.key===' '){ e.preventDefault(); stopAll();
      var sb=document.getElementById('btn-S');
      sb.classList.add('active'); setTimeout(function(){sb.classList.remove('active');},150);
      return;
    }
    var d=kmap[e.key]; if(!d) return;
    e.preventDefault();
    var b=document.getElementById('btn-'+d);
    if(b) b.classList.add('active');
    startDir(d);
  });

  document.addEventListener('keyup',function(e){
    var d=kmap[e.key]; if(!d) return;
    var b=document.getElementById('btn-'+d);
    if(b) b.classList.remove('active');
    stopAll();
  });

  /* disable long-press context menu on mobile */
  document.addEventListener('contextmenu',function(e){e.preventDefault();});
})();
</script>
</body>
</html>
)rawliteral";

// ===================== MOTOR HELPERS ========================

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

// =================== HTTP HANDLERS ==========================

void handleRoot() {
  server.send_P(200, "text/html", INDEX_HTML);
}

void handleCommand() {
  String dir    = server.arg("d");
  String spdStr = server.arg("s");

  int spd = currentSpeed;
  if (spdStr.length() > 0) {
    spd = constrain(spdStr.toInt(), 0, SERVO_MAX_OFFSET);
    currentSpeed = spd;
  }

  lastCmdTime = millis();

  if      (dir == "F") setMotors( spd,  spd);   // forward
  else if (dir == "B") setMotors(-spd, -spd);   // backward
  else if (dir == "L") setMotors(-spd,  spd);   // pivot left
  else if (dir == "R") setMotors( spd, -spd);   // pivot right
  else                 stopMotors();             // stop

  server.send(200, "text/plain", "OK");
}

// ======================== SETUP =============================

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println(F("\n========== RC Car Controller =========="));

  // Attach servos and stop them
  leftServo.attach(LEFT_SERVO_PIN);
  rightServo.attach(RIGHT_SERVO_PIN);
  stopMotors();
  Serial.println(F("[OK] Servos initialised (stopped)"));

  // Create WiFi Access Point
  WiFi.mode(WIFI_AP);
  WiFi.softAP(AP_SSID, AP_PASSWORD);
  delay(200);

  Serial.printf("[OK] WiFi AP  \"%s\"  started\n", AP_SSID);
  Serial.print(F("[OK] Open browser → http://"));
  Serial.println(WiFi.softAPIP());

  // Start web server
  server.on("/",    HTTP_GET, handleRoot);
  server.on("/cmd", HTTP_GET, handleCommand);
  server.begin();

  Serial.println(F("[OK] Web server running"));
  Serial.println(F("=======================================\n"));
}

// ======================== LOOP ==============================

void loop() {
  server.handleClient();

  // Safety timeout — stop motors if we haven't heard from the
  // controller in a while (connection drop, page closed, etc.)
  if (motorsActive && millis() - lastCmdTime > SAFETY_TIMEOUT_MS) {
    stopMotors();
    Serial.println(F("[SAFETY] Motors stopped — command timeout"));
  }
}
