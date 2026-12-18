/**
 * DISPLAY-ONLY reference values for gauge scales and threshold guide lines.
 *
 * mdt.snapshot.v1 does not carry LabVIEW's configuration, so these mirror the PLACEHOLDER
 * values of MDT Default Config.vi (Documentation/LabVIEW-Design.md section 2). They are NOT
 * verified motor data and they do NOT decide any state: every colour and alarm on the
 * dashboard comes from the `level` fields computed by LabVIEW. Update them here if the
 * LabVIEW configuration changes.
 */
export const DISPLAY_CONFIG = {
  placeholder: true,
  ratedLineVoltageV: 400,
  ratedPhaseVoltageV: 230,
  voltageWarningPct: 5,
  voltageAlarmPct: 10,
  unbalanceWarningPct: 2,
  unbalanceAlarmPct: 5,
  temperatureWarningC: 70,
  temperatureAlarmC: 85,
  temperatureScaleMinC: 0,
  temperatureScaleMaxC: 120,
  starTimeMinS: 2,
  starTimeMaxS: 15,
} as const;
