// Clinical cut-offs rather than average bands, so ordinary readings stay black: hypothermia below 35 °C and fever from 38 °C,
// bradycardia below 60 and tachycardia above 100 bpm, low blood pressure below 90/60 and the WHO hypertension threshold of 140/90
const normalRanges = {
  temperature: { min: 35, max: 37.9 },
  pulse: { min: 60, max: 100 },
  systolic: { min: 90, max: 139 },
  diastolic: { min: 60, max: 89 }
};

const isOutside = (value: number, { min, max }: { min: number, max: number }) => value < min || value > max;

export const isVitalOutOfRange = (vital: string, value: unknown, age: number | null | undefined): boolean => {
  if (value === null || value === undefined || value === '') {
    return false;
  }
  // Children's normal pulse and blood pressure differ from adults', so those are only checked for adults
  if ((vital === 'pulse' || vital === 'bp') && (age ?? 0) < 18) {
    return false;
  }
  if (vital === 'bp') {
    const match = /^\s*(\d{1,3})\s*\/\s*(\d{1,3})\s*$/.exec(String(value));
    return !!match && (isOutside(+match[1], normalRanges.systolic) || isOutside(+match[2], normalRanges.diastolic));
  }
  if (vital !== 'temperature' && vital !== 'pulse') {
    return false;
  }
  const number = Number(value);
  return !isNaN(number) && isOutside(number, normalRanges[vital]);
};
