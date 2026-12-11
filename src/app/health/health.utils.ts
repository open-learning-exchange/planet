// Adult clinical normal ranges: temperature from MedlinePlus, pulse and blood pressure from the American Heart Association
const normalRanges = {
  temperature: { min: 36.1, max: 37.2 },
  pulse: { min: 60, max: 100 },
  systolic: { min: 90, max: 119 },
  diastolic: { min: 60, max: 79 }
};

const isOutside = (value: number, { min, max }: { min: number, max: number }) => value < min || value > max;

export const isVitalOutOfRange = (vital: string, value: unknown): boolean => {
  if (value === null || value === undefined || value === '') {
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
