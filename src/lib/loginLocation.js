export function getLoginLocation(credentials) {
  const values = [
    credentials?.latitude,
    credentials?.longitude,
    credentials?.accuracy,
  ];
  if (values.some((value) => typeof value !== 'string' || !value.trim())) {
    return 'Unavailable';
  }
  const [latitude, longitude, accuracy] = values.map(Number);
  if (
    !values.every((value) => Number.isFinite(Number(value))) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    accuracy < 0 ||
    accuracy > 10000000
  ) {
    return 'Unavailable';
  }
  return `Device-reported: ${latitude.toFixed(5)}, ${longitude.toFixed(5)} (accuracy ±${Math.ceil(accuracy)} m)`;
}
