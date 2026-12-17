# Hardware Integration Plan — EEE3206 Motor Digital Twin

**Date:** 2026-12-17

---

## 1. Overview

This document describes the intended physical hardware arrangement and identifies specifications and decisions that are not yet finalised. It does not implement any hardware integration.

## 2. Hardware chain

```
Motor Sensors ──► Arduino Mega ──► ESP32 #1 ──► LoRa ──► ESP32 #2 ──► USB ──► LabVIEW
```

## 3. Board responsibilities

### 3.1 Arduino Mega

| Responsibility | Detail |
|---|---|
| Read analog voltage channels | 3 or 6 channels from voltage sensor module (ADC) |
| Compute RMS voltages | Sample at sufficient rate (e.g. 2 kHz per channel), compute RMS over one or more cycles |
| Read temperature sensor | Thermocouple/RTD with signal conditioning |
| Read digital inputs | Main contactor (NO aux), Star contactor (NO aux), Delta contactor (NO aux), Overload relay (NO 97-98) |
| Debounce digital inputs | Software debounce (e.g. 10 ms) |
| Package and send via UART | Structured binary message to ESP32 #1 at a fixed rate |

### 3.2 ESP32 #1 (Motor Node)

| Responsibility | Detail |
|---|---|
| Receive sensor data from Mega | UART at baud rate TBD |
| Assign sequence numbers | Monotonic U32, +1 per frame |
| Timestamp with node clock | millis() → Node Time ms (U32) |
| Send periodic data frames | At Config.Frame Period s intervals (1-5 s) |
| Send event frames | On contactor/overload state change, rate-limited |
| Manage LoRa transmission | SX1276/8 via SPI |

### 3.3 ESP32 #2 (Gateway)

| Responsibility | Detail |
|---|---|
| Receive LoRa frames | SX1276/8 via SPI |
| Forward to USB serial | Transparent relay with framing |
| Send heartbeat | Periodic proof-of-life for the USB link |

## 4. Sensor connections

### 4.1 Voltage measurement

**Sensor module:** isolated voltage sensor (e.g. ZMPT101B transformer-based module, or resistive divider with isolation)

**Connection for Line to Line arrangement:**
- Channel 1: between Phase A and Phase B → Vab
- Channel 2: between Phase B and Phase C → Vbc
- Channel 3: between Phase C and Phase A → Vca

**Connection for Phase to Neutral arrangement:**
- Channel 1: Phase A to Neutral → Va
- Channel 2: Phase B to Neutral → Vb
- Channel 3: Phase C to Neutral → Vc

**Connection for Both:**
- All 6 channels

The LabVIEW Config.Voltage Arrangement must match the physical sensor wiring.

**Not yet decided:**
- [ ] Voltage sensor module model
- [ ] Calibration procedure and constants
- [ ] Arduino Mega analog pin assignments
- [ ] ADC sampling rate and RMS computation window
- [ ] Whether to use 3 or 6 voltage channels

### 4.2 Temperature measurement

**Sensor type options:**
- Type K thermocouple with MAX6675/MAX31855 breakout (SPI to Mega)
- PT100 RTD with MAX31865 breakout (SPI to Mega)
- DS18B20 digital sensor (1-Wire to Mega)

**Not yet decided:**
- [ ] Sensor type and model
- [ ] Mounting location on motor
- [ ] Signal conditioning circuit
- [ ] Arduino Mega pin assignment

### 4.3 Contactor auxiliary contacts

Each contactor (main, star, delta) has a normally-open auxiliary contact. The overload relay has the 97-98 NO contact.

**Connection:** each auxiliary contact wired between an Arduino Mega digital input (with internal pull-up or external pull-down resistor) and the sensing supply.

**Limitation:** the 97-98 overload contact is not fail-safe (see LabVIEW-Design.md section 7). The recommended option B (sense 95-96 control circuit + keep 97-98) requires one extra isolated input.

**Not yet decided:**
- [ ] Arduino Mega digital pin assignments for 4 contacts
- [ ] Pull-up/pull-down resistor configuration
- [ ] Isolation method for contactor auxiliary contacts (optocoupler recommended)
- [ ] Whether to implement fail-safe overload detection (option B)

## 5. Data exchanged: Arduino Mega → ESP32 #1

A structured binary message over UART. Suggested format:

| Field | Type | Bytes | Description |
|---|---|---|---|
| Start byte | U8 | 1 | 0xAA |
| Va | Float32 | 4 | Phase A RMS voltage (V) |
| Vb | Float32 | 4 | Phase B RMS voltage (V) |
| Vc | Float32 | 4 | Phase C RMS voltage (V) |
| Vab | Float32 | 4 | Line AB RMS voltage (V) |
| Vbc | Float32 | 4 | Line BC RMS voltage (V) |
| Vca | Float32 | 4 | Line CA RMS voltage (V) |
| Temperature C | Float32 | 4 | Temperature (°C), or -127 for sensor fault |
| Flags | U8 | 1 | Bit 0: Main, Bit 1: Star, Bit 2: Delta, Bit 3: Overload |
| Checksum | U8 | 1 | XOR of all preceding bytes |
| End byte | U8 | 1 | 0x55 |
| **Total** | | **32** | |

**Not yet decided:**
- [ ] UART baud rate (9600, 57600, or 115200)
- [ ] Whether to use 3 or 6 voltage fields (depends on arrangement)
- [ ] Exact checksum algorithm
- [ ] Byte order (little-endian recommended for ARM)

## 6. LoRa packet structure

ESP32 #1 builds the LoRa frame from the Mega data plus its own fields:

| Field | Type | Bytes | Description |
|---|---|---|---|
| Kind | U8 | 1 | 1 = Data, 2 = Heartbeat |
| Seq | U32 | 4 | Frame sequence number (monotonic) |
| Node Time ms | U32 | 4 | ESP32 #1 millis() |
| Va | Float32 | 4 | Phase A voltage |
| Vb | Float32 | 4 | Phase B voltage |
| Vc | Float32 | 4 | Phase C voltage |
| Vab | Float32 | 4 | Line AB voltage |
| Vbc | Float32 | 4 | Line BC voltage |
| Vca | Float32 | 4 | Line CA voltage |
| Temperature C | Float32 | 4 | Motor temperature |
| Flags | U8 | 1 | Contactor and overload states |
| CRC | U16 | 2 | CRC-16 of all preceding bytes |
| **Total** | | **40** | Data frame |

**Heartbeat frame:** Kind (1) + CRC (2) = 3 bytes.

**Not yet decided:**
- [ ] LoRa frequency (433 MHz or 868/915 MHz depending on region)
- [ ] Spreading factor (SF7-SF12; lower = faster, higher = longer range)
- [ ] Bandwidth (125 kHz recommended)
- [ ] Coding rate (4/5 recommended)
- [ ] Maximum airtime budget and event frame rate limit
- [ ] CRC polynomial

## 7. USB serial packet structure

ESP32 #2 wraps each LoRa frame for VISA serial transport:

| Field | Type | Bytes | Description |
|---|---|---|---|
| Start marker | U8×2 | 2 | 0xAA 0x55 |
| Length | U16 | 2 | Payload length (little-endian) |
| Payload | variable | 3-40 | The LoRa frame as received |
| CRC-16 | U16 | 2 | CRC of payload |

**Not yet decided:**
- [ ] USB serial baud rate (115200 recommended)
- [ ] Exact start marker bytes
- [ ] Whether the gateway adds its own timestamp
- [ ] Escape mechanism for start marker bytes in payload (if needed)

## 8. Checksum and sequence handling

**Checksums at each layer:**
1. **Mega → ESP32 #1:** XOR checksum (simple, low overhead)
2. **LoRa frame:** CRC-16 computed by ESP32 #1, verified by ESP32 #2 (or by LoRa hardware CRC)
3. **USB serial:** CRC-16 computed by ESP32 #2, verified by LabVIEW frame parser

**Sequence numbers:**
- Assigned by ESP32 #1, monotonic U32
- +1 per frame (periodic or event)
- Wraps at 2^32 (LabVIEW handles wrap-safe subtraction)
- Reset to 0/1 on ESP32 #1 restart → LabVIEW detects via node time regression

**LabVIEW's existing sequence handling (MDT Packet Sequence.vi):**
- Same Seq → Duplicate (rejected)
- Seq gap → Missed Frames count + COMM.SEQ_GAP alarm
- Seq regression with node time regression → Restart detected
- Seq regression without node time regression → Invalid (rejected)

## 9. Expected transmission intervals

| Transmission | Interval | Source |
|---|---|---|
| Mega → ESP32 #1 (UART) | 100-500 ms (TBD) | Arduino loop |
| Periodic data frame (LoRa) | Frame Period s (1-5 s, default 2 s) | Config |
| Event frame (LoRa) | On contactor/overload change | Rate-limited |
| Gateway heartbeat (USB) | < Heartbeat Timeout s (default < 15 s) | ESP32 #2 |
| LabVIEW dashboard tick | 100 ms | Main Dashboard While Loop |
| Snapshot JSON file write | 1 s (when enabled) | Main Dashboard |

## 10. LabVIEW integration point

When the hardware is ready, the LabVIEW change is localised:

**Current (simulation):**
```
Sim Controls → MDT Sim Motor → MDT Sim Link → Packet (MDT Packet)
```

**Hardware (production):**
```
VISA Serial Read → Frame Parser → Packet (MDT Packet)
```

The frame parser is a new VI that:
1. Reads bytes from VISA serial port
2. Finds start markers and extracts framed packets
3. Verifies CRC-16
4. Decodes the payload into MDT Packet (Kind, Valid, Sample)
5. Sets Valid = FALSE for checksum failures or malformed frames

Everything downstream (MDT Check Link.vi and below) is unchanged.

## 11. Undecided hardware specifications

| Category | Decision needed |
|---|---|
| **Voltage sensors** | Module model, calibration, pin assignments, 3 vs 6 channels |
| **Temperature sensor** | Type (thermocouple/RTD/digital), model, mounting |
| **Contactor wiring** | Pin assignments, isolation method, pull-up/down |
| **Overload detection** | Whether to implement fail-safe option B |
| **Mega-ESP32 UART** | Baud rate, message format, byte order |
| **LoRa parameters** | Frequency, SF, BW, CR, airtime budget |
| **USB serial** | Baud rate, framing protocol, gateway heartbeat format |
| **CRC algorithm** | Polynomial for each layer |
| **Power supply** | Motor-side power for Mega + ESP32 #1 |
| **Enclosure** | Protection rating for motor-side electronics |
