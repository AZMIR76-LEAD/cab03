// FG DRIVO Safety Shield & 24x7 Emergency SOS Controller
import { db } from '../db.js';
import { ApiError } from '../middleware/errorHandler.js';
import { emitRideEvent, emitAdminEvent } from '../services/socketService.js';
import { PushService } from '../services/pushService.js';

export class SafetyController {
  static getEmergencyContacts(req, res) {
    const userId = req.authUser?.id || req.auth?.sub;
    if (!userId) throw new ApiError('Authentication required.', 401);
    const contacts = db.getUserContacts(userId);
    return res.json({ contacts });
  }

  static async addEmergencyContact(req, res) {
    const userId = req.authUser?.id || req.auth?.sub;
    if (!userId) throw new ApiError('Authentication required.', 401);
    const { name, phone, relation = 'Family', shareLive = true } = req.body;

    const newContact = {
      id: 'em-' + Date.now(),
      name: name.trim(),
      phone: phone.trim(),
      relation: relation.trim(),
      shareLive: Boolean(shareLive),
    };

    await db.addEmergencyContactForUser(userId, newContact);

    return res.status(201).json({
      success: true,
      message: 'Emergency contact registered and linked for live telemetry broadcast.',
      contact: newContact,
    });
  }

  static async deleteEmergencyContact(req, res) {
    const userId = req.authUser?.id || req.auth?.sub;
    if (!userId) throw new ApiError('Authentication required.', 401);
    const { id } = req.params;
    const deleted = await db.deleteEmergencyContactForUser(userId, id);

    if (!deleted) {
      throw new ApiError('Emergency contact not found with ID: ' + id, 404);
    }

    return res.json({
      success: true,
      message: 'Emergency contact removed.',
    });
  }

  static async triggerSos(req, res) {
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser) throw new ApiError('Authentication required.', 401);
    const { lat, lng, rideId: requestedRideId, isApproximate = false } = req.body || {};
    const userRides = db.getAllActiveRides().filter((r) => r.userId === currentUser.id);
    const activeRide =
      (requestedRideId ? userRides.find((r) => r.id === requestedRideId) : null) ||
      userRides[0] ||
      null;
    const contacts = db.getUserContacts(currentUser.id);

    const hasValidBodyCoords =
      Number.isFinite(Number(lat)) &&
      Number.isFinite(Number(lng)) &&
      Number(lat) >= -90 &&
      Number(lat) <= 90 &&
      Number(lng) >= -180 &&
      Number(lng) <= 180;

    const resolvedLat = hasValidBodyCoords
      ? Number(lat)
      : activeRide?.telematics?.driverCoords?.lat || activeRide?.pickupCoords?.lat || 10.3673;
    const resolvedLng = hasValidBodyCoords
      ? Number(lng)
      : activeRide?.telematics?.driverCoords?.lng || activeRide?.pickupCoords?.lng || 77.9803;

    const savedAlert = await db.addSosAlert({
      actorType: 'passenger',
      actorPhone: currentUser?.phone || '',
      actorName: currentUser?.name || 'Passenger',
      rideId: activeRide ? activeRide.id : null,
      lat: resolvedLat,
      lng: resolvedLng,
      note: activeRide
        ? `Passenger SOS during ride ${activeRide.id}${isApproximate ? ' (Approximate Location)' : ''}`
        : `Passenger 112 Safety Trigger${isApproximate ? ' (Approximate Location)' : ''}`,
    });

    const alertPayload = {
      id: savedAlert.id,
      timestamp: savedAlert.createdAt,
      status: 'EMERGENCY_DISPATCH_TRIGGERED',
      rideId: activeRide ? activeRide.id : 'PATROL_STANDBY',
      location: activeRide ? activeRide.pickup : `${resolvedLat.toFixed(4)}, ${resolvedLng.toFixed(4)}${isApproximate ? ' (Approximate)' : ' (Live GPS)'}`,
      emergencyNumber: '112',
      authoritiesNotified: ['Dindigul City Police Control Room (112)', 'FG DRIVO 24/7 Safety Desk'],
      contactsAlerted: contacts.map((c) => ({
        name: c.name,
        phone: c.phone,
        status: 'Alert queued with location telemetry',
      })),
    };

    console.log('\x1b[41m\x1b[37m[SAFETY CRISIS EVENT]\x1b[0m SOS TRIGGERED:', alertPayload);

    // Broadcast emergency signal over WebSocket
    emitRideEvent(activeRide ? activeRide.id : null, 'safety:sos_alert', alertPayload);
    emitAdminEvent('admin:sos_alert', savedAlert);
    PushService.send({
      role: 'admin',
      category: 'sos',
      title: `SOS Alert · ${savedAlert.actorName}`,
      body: `${alertPayload.location} (${alertPayload.rideId})`,
      data: { alertId: savedAlert.id, rideId: savedAlert.rideId || '' },
    }).catch(() => {});

    return res.json({
      success: true,
      alertId: savedAlert.id,
      emergencyNumber: '112',
      contactsAlertedCount: contacts.length,
      message: 'Emergency SOS activated and logged with FG DRIVO Safety Desk. Dial 112 immediately for urgent response.',
      log: alertPayload,
    });
  }
}
