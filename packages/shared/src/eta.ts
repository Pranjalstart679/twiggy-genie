const EARTH_RADIUS_KM = 6371;
const AVG_URBAN_SPEED_KMH = 20;
const PICKUP_OVERHEAD_MINS = 5;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function calculateTravelMinutes(
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): { distanceKm: number; travelMinutes: number } {
  const distanceKm = Math.round(haversineDistanceKm(userLat, userLng, restLat, restLng) * 100) / 100;
  const travelMinutes = Math.ceil((distanceKm / AVG_URBAN_SPEED_KMH) * 60) + PICKUP_OVERHEAD_MINS;
  return { distanceKm, travelMinutes };
}

export function calculateDeliveryEta(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): { distanceKm: number; travelMinutes: number; deliveryEtaMinutes: number } {
  const { distanceKm, travelMinutes } = calculateTravelMinutes(userLat, userLng, restLat, restLng);
  return {
    distanceKm,
    travelMinutes,
    deliveryEtaMinutes: prepMinutes + travelMinutes,
  };
}
