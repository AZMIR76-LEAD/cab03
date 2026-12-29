// FG DRIVO Captains & Fleet Telemetry Controller
import { db } from '../db.js';
import { CITY_INFO } from '../config/constants.js';

export class DriversController {
  static getNearby(req, res) {
    const drivers = db.get('drivers') || [];

    // Preserve real geographic { lat, lng } coords; only jitter legacy { x, y } demo coordinates
    const jittered = drivers.map((driver) => {
      const c = driver?.coords || {};
      const lat = Number(c.lat);
      const lng = Number(c.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        return {
          ...driver,
          coords: { lat, lng },
        };
      }
      if (Number.isFinite(Number(c.x)) && Number.isFinite(Number(c.y))) {
        const deltaX = (Math.random() * 0.4 - 0.2);
        const deltaY = (Math.random() * 0.4 - 0.2);
        const newX = Math.min(Math.max(Number(c.x) + deltaX, CITY_INFO.bounds.minX), CITY_INFO.bounds.maxX);
        const newY = Math.min(Math.max(Number(c.y) + deltaY, CITY_INFO.bounds.minY), CITY_INFO.bounds.maxY);
        return {
          ...driver,
          coords: {
            x: parseFloat(newX.toFixed(2)),
            y: parseFloat(newY.toFixed(2)),
          },
        };
      }
      return {
        ...driver,
        coords: {
          lat: CITY_INFO.centerCoords.lat,
          lng: CITY_INFO.centerCoords.lng,
        },
      };
    });

    return res.json({
      success: true,
      city: CITY_INFO.name,
      state: CITY_INFO.state,
      rtoCode: CITY_INFO.rtoCode,
      activeCabs: 184,
      count: jittered.length,
      drivers: jittered,
      timestamp: new Date().toISOString(),
    });
  }
}
