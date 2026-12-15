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

  static async addPlace(req, res) {
    const userId = req.authUser?.id || req.auth?.sub;
    if (!userId) throw new ApiError('Authentication required.', 401);
    const { name, address, type = 'favorite', coords = { x: 50, y: 50 } } = req.body;

    const newPlace = {
      id: 'place-' + Date.now(),
      type,
      name: name.trim(),
      address: address.trim(),
      coords,
    };

    await db.addSavedPlaceForUser(userId, newPlace);

    return res.status(201).json({
      success: true,
      message: 'Saved place created successfully.',
      place: newPlace,
    });
  }

  static async deletePlace(req, res) {
    const userId = req.authUser?.id || req.auth?.sub;
    if (!userId) throw new ApiError('Authentication required.', 401);
    const { id } = req.params;
    const deleted = await db.deleteSavedPlaceForUser(userId, id);

    if (!deleted) {
      throw new ApiError('Saved place not found with ID: ' + id, 404);
    }

    return res.json({
      success: true,
      message: 'Saved place deleted successfully.',
    });
  }
}
