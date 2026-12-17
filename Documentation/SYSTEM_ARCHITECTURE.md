# System Architecture — EEE3206 Motor Digital Twin

**Date:** 2026-12-17

---

## 1. System overview

The motor digital twin monitors a three-phase induction motor with star-delta starter through a chain of embedded and desktop systems:

```
┌─────────────────────────┐
│   Three-Phase Motor     │
│   + Star-Delta Starter  │
│   + Overload Relay      │
│   + Temperature Sensor  │
└──────────┬──────────────┘
           │ Sensor wiring
           ▼
┌──────────────────┐    Serial    ┌──────────────────┐
│   Arduino Mega   │ ──────────► │   ESP32 #1       │
│   (Sensor Hub)   │    (UART)   │   (Motor Node)   │
└──────────────────┘             └────────┬─────────┘
                                          │ LoRa (SX1276/8)
                                          ▼
                                 ┌──────────────────┐
                                 │   ESP32 #2       │
                                 │   (Gateway)      │
                                 └────────┬─────────┘
                                          │ USB Serial
                                          ▼
                                 ┌──────────────────┐
                                 │   LabVIEW PC     │
                                 │   (Main Dashboard)│
                                 └────────┬─────────┘
                                          │ JSON (file/TCP/HTTP — TBD)
                                          ▼
                                 ┌──────────────────┐
                                 │   Node.js Backend │
                                 │   + Next.js UI   │
                                 └──────────────────┘
```

## 2. Monitored parameters (version 1)

| Parameter | Source | Count |
|---|---|---|
| Three-phase voltage (RMS) | Voltage sensor module | 3 or 6 channels |
| Motor temperature | Thermocouple / RTD | 1 channel |
| Star contactor state | Auxiliary contact (NO) | 1 digital |
| Delta contactor state | Auxiliary contact (NO) | 1 digital |
| Main contactor state | Auxiliary contact (NO) | 1 digital |
| Overload relay trip | Auxiliary contact (NO, 97-98) | 1 digital |

**Not in version 1:** current, speed, vibration, power, thermal prediction model.

## 3. Signal chain components

### 3.1 Motor and sensors

The three-phase induction motor has a star-delta starter with three contactors (main, star, delta) and a thermal overload relay. Each contactor has a normally-open auxiliary contact that provides a dry digital signal indicating its state.

The voltage measurement uses an isolated voltage sensor module (e.g. ZMPT101B or similar) that produces a scaled analog signal proportional to the RMS voltage on each phase.

The temperature measurement uses a thermocouple or RTD with appropriate signal conditioning.

### 3.2 Arduino Mega (Sensor Hub)

**Role:** reads all physical sensors and sends processed readings to ESP32 #1 over UART.

**Responsibilities:**
- Read 3 or 6 analog voltage channels (ADC)
- Read 1 analog temperature channel (with thermocouple/RTD conditioning)
- Read 4 digital inputs (main, star, delta contactors + overload relay)
- Debounce digital inputs
- Compute RMS voltages from analog samples
- Package readings into a structured serial message for ESP32 #1
- Send at a fixed interval or on contactor/overload state change

**Data sent to ESP32 #1 (UART):**
- Va, Vb, Vc (phase-to-neutral RMS, V) — or Vab, Vbc, Vca (line-to-line), depending on sensor wiring
- Temperature C
- Main Closed, Star Closed, Delta Closed (boolean)
- Overload Tripped (boolean)

**Not yet decided:**
- Exact pin assignments for analog and digital inputs
- ADC resolution and sampling rate for RMS computation
- UART baud rate and message format between Mega and ESP32 #1
- Voltage sensor module model and calibration
- Temperature sensor type and signal conditioning circuit

### 3.3 ESP32 #1 (Motor Node)

**Role:** receives sensor data from the Arduino Mega, timestamps it, and transmits over LoRa.

**Responsibilities:**
- Receive sensor readings from Arduino Mega via UART
- Assign a monotonically increasing sequence number (Seq, U32)
- Timestamp with its own millisecond clock (Node Time ms, U32 — wraps every 49.7 days)
- Transmit periodic data frames at Frame Period intervals (1-5 s, configurable)
- Transmit event frames immediately on contactor or overload state change (rate-limited for LoRa airtime)
- Transmit heartbeat frames at a configurable interval (default 5 s when no data to send)

**LoRa packet structure (data frame):**

| Field | Type | Bytes | Description |
|---|---|---|---|
| Kind | U8 | 1 | 1 = Data, 2 = Heartbeat |
| Seq | U32 | 4 | Frame sequence number |
| Node Time ms | U32 | 4 | Node millisecond clock |
| Va | Float32 | 4 | Phase A voltage (RMS, V) |
| Vb | Float32 | 4 | Phase B voltage |
| Vc | Float32 | 4 | Phase C voltage |
| Vab | Float32 | 4 | Line AB voltage |
| Vbc | Float32 | 4 | Line BC voltage |
| Vca | Float32 | 4 | Line CA voltage |
| Temperature C | Float32 | 4 | Motor temperature (°C) |
| Flags | U8 | 1 | Bit 0: Main, Bit 1: Star, Bit 2: Delta, Bit 3: Overload |
| Checksum | U16 | 2 | CRC-16 or similar |
| **Total** | | **~40** | |

**Heartbeat frame:** Kind (1 byte) + Checksum (2 bytes) = 3 bytes minimum.

**Not yet decided:**
- Exact LoRa parameters (frequency, spreading factor, bandwidth, coding rate)
- Maximum LoRa payload size and airtime budget
- Event frame rate limiting strategy
- Checksum algorithm (CRC-16 recommended)
- Whether line-to-line voltages are computed on the Mega or the ESP32
- Pin assignments for LoRa module (SPI) and UART to Mega

### 3.4 ESP32 #2 (Gateway)

**Role:** receives LoRa frames from ESP32 #1 and forwards them to LabVIEW over USB serial.

**Responsibilities:**
- Receive LoRa frames
- Forward each frame over USB serial with framing for LabVIEW's VISA parser
- Send its own periodic heartbeat (proves USB link is alive even when no LoRa frames arrive)
- Do not modify the frame content (the gateway is transparent)

**USB serial packet structure:**

The gateway wraps each LoRa frame for serial transport. A simple framing protocol:

| Field | Type | Description |
|---|---|---|
| Start marker | 2 bytes | e.g. `0xAA 0x55` |
| Length | U16 | Payload length |
| Payload | variable | The LoRa frame as received |
| Checksum | U16 | CRC-16 of payload |
| End marker | 1 byte | e.g. `0x0D` |

**Not yet decided:**
- USB serial baud rate (115200 recommended)
- Exact framing protocol (start/end markers, escaping)
- Gateway heartbeat format and interval
- Whether the gateway adds its own timestamp

### 3.5 LabVIEW (Main Dashboard)

**Role:** receives serial packets, processes all monitoring data, runs the operator dashboard, and exports JSON for the web application.

**Current state:** fully implemented with a simulator replacing the serial input. The processing pipeline (Check Link → Process Sample → Alarms → Snapshot JSON) is production-ready.

**What changes when hardware is connected:**
1. Replace MDT Sim Motor.vi + MDT Sim Link.vi with VISA serial read + frame parser
2. The frame parser produces MDT Packet (Kind, Valid, Sample) — the same type the simulator produces
3. Everything downstream of MDT Check Link.vi is unchanged

### 3.6 Node.js + Next.js (Web Application)

**Role:** consumes the LabVIEW JSON snapshot and presents a web-based monitoring dashboard.

**Not yet built.** See WEB_INTEGRATION_GUIDE.md for the recommended architecture.

## 4. Communication failure handling

The system handles communication failures at every link:

| Failure | Detection | LabVIEW Response |
|---|---|---|
| Arduino Mega stops sending | ESP32 #1 sends stale/default data | LabVIEW sees sensor faults |
| ESP32 #1 stops transmitting | No LoRa frames received | Stale → Node Lost alarm |
| LoRa link lost | Same as above | Stale → Node Lost alarm |
| ESP32 #2 (gateway) fails | No USB serial traffic | Gateway Lost alarm |
| USB cable disconnected | Same as above | Gateway Lost alarm |
| ESP32 #1 restarts | Seq number resets | COMM.RESTART alarm, monitoring resumes |
| Corrupted packet | Checksum fails | Invalid Packet counter, frame rejected |
| Duplicate frame | Same Seq number | Duplicate counter, frame rejected |
| Missing frames | Seq gap | COMM.SEQ_GAP alarm, Missed Frames counter |

**Recovery:** automatic when communication resumes. The first valid data frame restores live monitoring. Latched alarms remain until acknowledged by the operator.

## 5. Timing architecture

| Clock | Source | Used for |
|---|---|---|
| Node Time ms | ESP32 #1 millis() | Motor event timing (starter sequence, overload) |
| PC Time ms | LabVIEW Tick Count (ms) | Link timing (stale, lost), alarm timestamps |
| Timestamp | LabVIEW Get Date/Time | JSON snapshot time, alarm history |

The node clock and PC clock are independent. Motor timing uses the node clock because LoRa delivery delay varies; link timing uses the PC clock because it measures time since the last received packet.

## 6. Data flow summary

```
Physical sensors → [analog/digital] → Arduino Mega
Arduino Mega → [UART, structured message] → ESP32 #1
ESP32 #1 → [LoRa, 40-byte frames at 1-5 s] → ESP32 #2
ESP32 #2 → [USB serial, framed packets] → LabVIEW VISA
LabVIEW → [MDT Packet typedef] → Processing pipeline
Processing pipeline → [MDT Monitor typedef] → MDT Snapshot JSON
MDT Snapshot JSON → [JSON file or TCP] → Node.js backend
Node.js backend → [WebSocket] → Next.js browser client
```
