// FG DRIVO Saved Places & Bookmarks Controller (User-Scoped)
import { db } from '../db.js';
import { ApiError } from '../middleware/errorHandler.js';

export class PlacesController {
  static getPlaces(req, res) {
    const userId = req.authUser?.id || req.auth?.sub;
    if (!userId) throw new ApiError('Authentication required.', 401);
    const places = db.getUserPlaces(userId);
    return res.json({ places });
  }

  static addPlace(req, res) {
    const userId = req.authUser?.id || req.auth?.sub;
    if (!userId) throw new ApiError('Authentication required.', 401);
    const { name, address, type = 'favorite', coords = { x: 50, y: 50 } } = req.body;
    const places = db.getUserPlaces(userId);

    const newPlace = {
      id: 'place-' + Date.now(),
      type,
      name: name.trim(),
      address: address.trim(),
      coords,
    };

    places.push(newPlace);
    db.saveUserPlaces(userId, places);

    return res.status(201).json({
      success: true,
      message: 'Saved place created successfully.',
      place: newPlace,
    });
  }

  static deletePlace(req, res) {
    const userId = req.authUser?.id || req.auth?.sub;
    if (!userId) throw new ApiError('Authentication required.', 401);
    const { id } = req.params;
    const places = db.getUserPlaces(userId);
    const exists = places.some((p) => p.id === id);

    if (!exists) {
      throw new ApiError('Saved place not found with ID: ' + id, 404);
    }

    const filtered = places.filter((p) => p.id !== id);
    db.saveUserPlaces(userId, filtered);

    return res.json({
      success: true,
      message: 'Saved place deleted successfully.',
    });
  }
}
