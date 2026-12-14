// Source: Google Maps Platform Code Assist
// FG DRIVO Routes & Directions Gateway
import { Router } from 'express';
import { RoutesService } from '../services/routesService.js';
import { isValidLatLng } from '../middleware/validator.js';

const router = Router();

router.get('/directions', async (req, res, next) => {
  try {
    const { origin, destination, travelMode, routingPreference } = req.query;

    let oCoords = { lat: 10.3644, lng: 77.9702 }; // Dindigul Junction default
    let dCoords = { lat: 10.3812, lng: 77.9480 }; // Palani Rd Bypass default

    if (origin) {
      const parts = String(origin).split(',').map((s) => parseFloat(s.trim()));
      if (parts.length < 2 || !isValidLatLng(parts[0], parts[1])) {
        return res.status(400).json({ error: 'Invalid origin coordinates' });
      }
      oCoords = { lat: parts[0], lng: parts[1] };
    }

    if (destination) {
      const parts = String(destination).split(',').map((s) => parseFloat(s.trim()));
      if (parts.length < 2 || !isValidLatLng(parts[0], parts[1])) {
        return res.status(400).json({ error: 'Invalid destination coordinates' });
      }
      dCoords = { lat: parts[0], lng: parts[1] };
    }

    const route = await RoutesService.getDirections({
      origin: oCoords,
      destination: dCoords,
      travelMode: travelMode || 'DRIVE',
      routingPreference: routingPreference || 'TRAFFIC_AWARE',
    });

    return res.json({
      success: true,
      route,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/directions', async (req, res, next) => {
  try {
    const { origin, destination, travelMode, routingPreference } = req.body || {};

    if (!origin || !destination || !isValidLatLng(origin.lat, origin.lng) || !isValidLatLng(destination.lat, destination.lng)) {
      return res.status(400).json({ error: 'Valid origin and destination coordinates (-90..90, -180..180) are required' });
    }

    const route = await RoutesService.getDirections({
      origin: { lat: Number(origin.lat), lng: Number(origin.lng) },
      destination: { lat: Number(destination.lat), lng: Number(destination.lng) },
      travelMode: travelMode || 'DRIVE',
      routingPreference: routingPreference || 'TRAFFIC_AWARE',
    });

    return res.json({
      success: true,
      route,
    });
  } catch (err) {
    next(err);
  }
});

export default router;

