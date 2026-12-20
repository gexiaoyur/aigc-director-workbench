import contract from "../../../../aigc_director/domain/shot-time-setting.v1.json" with { type: "json" };

export const SHOT_TIME_OPTIONS = Object.freeze([...contract.values]);

export function shotTimeOptions(currentValue) {
  const current = typeof currentValue === "string" ? currentValue : "";
  const options = SHOT_TIME_OPTIONS.map((value) => ({ value, label: value, valid: true }));
  if (!SHOT_TIME_OPTIONS.includes(current)) {
    options.unshift({ value: current, label: current ? `${current}（历史值，请确认）` : "未提供（请选择）", valid: false });
  }
  return options;
}

export function preserveUnchangedLegacyTime(values, originalTimeSetting) {
  const result = { ...values };
  const original = originalTimeSetting ?? "";
  // A whole-form save may change another field. Do not silently choose day
  // interior or re-submit an invalid legacy enum that the director did not edit.
  if (!SHOT_TIME_OPTIONS.includes(original) && result.time_setting === original) {
    delete result.time_setting;
  }
  return result;
}
