// FG DRIVO Core Rides & Dispatch Controller
import crypto from 'crypto';
import { db } from '../db.js';
import { VEHICLE_PRICING, RIDE_STATUSES } from '../config/constants.js';
import { calculateFare, getAllFareEstimates } from '../services/pricingService.js';
import { RideSimulationService } from '../services/rideSimulationService.js';
import { DispatchAlgorithmService } from '../services/dispatchAlgorithmService.js';
import { RoutesService } from '../services/routesService.js';
import { broadcastRideOffer, emitRideEvent, emitAdminEvent } from '../services/socketService.js';
import { PushService } from '../services/pushService.js';
import { ApiError } from '../middleware/errorHandler.js';

export class RidesController {
  static async getFareEstimates(req, res, next) {
    try {
      let distanceKm = req.query.distanceKm ? parseFloat(req.query.distanceKm) : null;
      let durationMin = req.query.durationMin ? parseInt(req.query.durationMin, 10) : null;
      const pickup = req.query.pickup || 'Pickup Location';
      const destination = req.query.destination || 'Destination Location';
      const originLat = parseFloat(req.query.originLat);
      const originLng = parseFloat(req.query.originLng);
      const destLat = parseFloat(req.query.destLat);
      const destLng = parseFloat(req.query.destLng);

      let route = null;
      if (!Number.isFinite(distanceKm) || !Number.isFinite(durationMin) || distanceKm <= 0) {
        const oCoords = Number.isFinite(originLat) && Number.isFinite(originLng)
          ? { lat: originLat, lng: originLng }
          : { lat: 10.3644, lng: 77.9702 };
        const dCoords = Number.isFinite(destLat) && Number.isFinite(destLng)
          ? { lat: destLat, lng: destLng }
          : { lat: 10.3812, lng: 77.9480 };
        try {
          route = await RoutesService.getDirections({ origin: oCoords, destination: dCoords });
          distanceKm = route.distanceKm;
          durationMin = route.durationMin;
        } catch (e) {
          distanceKm = DispatchAlgorithmService.calculateHaversineDistance(oCoords, dCoords) || 1.2;
          durationMin = Math.max(4, Math.round(distanceKm * 2.8));
        }
      }

      const estimates = getAllFareEstimates(distanceKm, durationMin);

      return res.json({
        distanceKm,
        durationMin,
        pickup,
        destination,
        route,
        estimates,
      });
    } catch (err) {
      next(err);
    }
  }

  static async bookRide(req, res) {
    const {
      category = 'sedan',
      pickup = '',
      destination = '',
      fare,
      paymentMethod = 'Cash',
      pickupCoords = { lat: 10.3673, lng: 77.9803 },
      destinationCoords = { lat: 10.2833, lng: 77.9167 },
      riderName,
      riderPhone,
      idempotencyKey = '',
      distanceKm: clientDistanceKm,
      durationMin: clientDurationMin,
    } = req.body;

    const currentUser = req.authUser || (await db.getUserFromReq(req));
    const finalRiderName = currentUser?.name || riderName || 'Passenger';
    const finalRiderPhone = currentUser?.phone || riderPhone || '';
    const userId = currentUser ? currentUser.id : null;

    // Prevent duplicate submissions when client retries with same idempotencyKey
    if (idempotencyKey && userId) {
      const existing = db.getAllActiveRides().find(
        (r) =>
          r.userId === userId &&
          r.idempotencyKey === String(idempotencyKey) &&
          r.status !== RIDE_STATUSES.CANCELLED
      );
      if (existing) {
        return res.json({
          success: true,
          deduplicated: true,
          message: 'Existing ride request returned safely.',
          ride: existing,
        });
      }
    }

    // Calculate real road distance and traffic duration
    let distanceKm = Number.isFinite(Number(clientDistanceKm)) && Number(clientDistanceKm) > 0 ? Number(clientDistanceKm) : null;
    let durationMin = Number.isFinite(Number(clientDurationMin)) && Number(clientDurationMin) > 0 ? Math.round(Number(clientDurationMin)) : null;
    let routeInfo = null;
    try {
      if (pickupCoords && destinationCoords) {
        routeInfo = await RoutesService.getDirections({
          origin: pickupCoords,
          destination: destinationCoords,
        });
        if (routeInfo && routeInfo.distanceKm) {
          distanceKm = routeInfo.distanceKm;
          durationMin = routeInfo.durationMin;
        }
      }
    } catch (e) {
      console.warn('[RidesController] Route calculation fallback:', e.message);
    }
    if (!distanceKm || !durationMin) {
      distanceKm = Number((DispatchAlgorithmService.calculateHaversineDistance(pickupCoords, destinationCoords) * 1.25).toFixed(2)) || 1.2;
      durationMin = Math.max(4, Math.round(distanceKm * 2.8));
    }

    const pricing = VEHICLE_PRICING[category] || VEHICLE_PRICING.sedan;
    const fareDetails = calculateFare(category, distanceKm, durationMin);
    const totalFare = fare && Number(fare) > 0 ? Math.round(Number(fare)) : fareDetails.total;
    const consistentBreakdown = {
      ...fareDetails.breakdown,
      estimatedTotal: fareDetails.total,
      negotiatedAdjustment: totalFare !== fareDetails.total ? totalFare - fareDetails.total : 0,
      total: totalFare,
    };

    const rideId = 'RX-' + Math.floor(10000 + Math.random() * 90000);

    const normalizeCat = (cat) => {
      if (!cat) return '';
      const c = String(cat).toLowerCase().trim();
      if (c === 'all') return '';
      if (c.includes('suv')) return 'suv';
      if (c.includes('mini')) return 'mini';
      if (c.includes('premium')) return 'premium';
      if (c.includes('sedan')) return 'sedan';
      return c;
    };

    const targetCategory = normalizeCat(category);

    const newRide = {
      id: rideId,
      userId,
      idempotencyKey: idempotencyKey ? String(idempotencyKey).slice(0, 80) : '',
      shareToken: crypto.randomBytes(12).toString('hex'),
      createdAt: new Date().toISOString(),
      status: RIDE_STATUSES.FINDING_DRIVER,
      category: pricing.name,
      vehicleType: targetCategory,
      pickup: pickup || 'Pickup Point',
      destination: destination || 'Destination Point',
      pickupCoords,
      destinationCoords,
      route: routeInfo,
      distanceKm,
      durationMin,
      fare: totalFare,
      fareBreakdown: consistentBreakdown,
      paymentMethod,
      paymentStatus: 'Pending',
      otp: String(Math.floor(1000 + Math.random() * 9000)),
      riderName: finalRiderName,
      riderPhone: finalRiderPhone,
      declinedBy: [],
      driver: null, // NO DEFAULT DRIVER - Waiting for real driver in Driver App
      telematics: {
        etaMinutes: 3,
        distanceToPickupKm: 1.2,
        driverCoords: null,
        heading: 90,
        lastUpdated: new Date().toISOString(),
      },
    };

    db.saveActiveRide(newRide);

    const drivers = db.get('drivers') || [];
    const onlineDrivers = drivers.filter((d) => {
      if (!d.isOnline) return false;
      const driverCat = normalizeCat(d.vehicle?.category || d.vehicle?.model || d.vehicleType);
      return !driverCat || driverCat === targetCategory;
    });
    const hasOnlineDrivers = onlineDrivers.length > 0;

    // Broadcast ride offer to real connected driver partners matching this vehicle category
    broadcastRideOffer({
      offerId: 'OFFER-' + Math.floor(1000 + Math.random() * 9000),
      tripId: rideId,
      rideId,
      category: targetCategory,
      vehicleType: targetCategory,
      categoryName: pricing.name,
      pickupArea: newRide.pickup,
      pickupDistanceKm: 1.2,
      pickupEtaMins: 3,
      destinationArea: newRide.destination,
      estimatedEarnings: Math.round(totalFare * 0.88),
      fare: totalFare,
      distanceKm,
      pickupCoords,
      destinationCoords,
      riderName: newRide.riderName,
      riderPhone: newRide.riderPhone,
      timeoutSeconds: 30,
    });

    console.log(`\x1b[32m[Dispatch]\x1b[0m New ride ${rideId} (${targetCategory}) broadcasted to driver pool: ${newRide.pickup} -> ${newRide.destination} (₹${totalFare}) [Matching Online: ${onlineDrivers.length}]`);

    emitAdminEvent('admin:fleet_updated', { type: 'ride_requested', rideId, fare: totalFare, category: targetCategory });
    PushService.send({
      role: 'driver',
      category: 'ride_offer',
      title: `New ${pricing.name} Ride · ₹${totalFare}`,
      body: `${newRide.pickup} → ${newRide.destination} (${distanceKm} km)`,
      data: { rideId, category: targetCategory, fare: totalFare },
    }).catch(() => {});

    if (!hasOnlineDrivers) {
      console.log(`\x1b[33m[Dispatch]\x1b[0m 0 drivers currently online for ${targetCategory} ride ${rideId}`);
      setTimeout(() => {
        emitRideEvent(rideId, 'ride:no_drivers_available', {
          rideId,
          category: targetCategory,
          message: "Drivers couldn't be reached at this moment",
        });
      }, 3000);
    }

    return res.status(201).json({
      success: true,
      message: 'Ride request dispatched. Waiting for active driver partner.',
      ride: newRide,
      hasOnlineDrivers,
      onlineDriversCount: onlineDrivers.length,
    });
  }

  static async getActiveRide(req, res) {
    const { rideId } = req.query;
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }

    let activeRide = null;
    if (rideId) {
      const candidate = db.getActiveRide(rideId);
      if (candidate && candidate.userId && candidate.userId !== currentUser.id) {
        throw new ApiError('Forbidden: you cannot access another passenger ride.', 403);
      }
      if (candidate && candidate.userId === currentUser.id) {
        activeRide = candidate;
      }
    } else {
      const allRides = db.getAllActiveRides();
      activeRide = allRides.find(
        (r) => r.userId === currentUser.id && r.status !== 'Completed' && r.status !== 'cancelled'
      ) || null;
    }
    return res.json({
      active: !!activeRide,
      ride: activeRide,
    });
  }

  static advanceSimulation(req, res) {
    if (process.env.NODE_ENV === 'production') {
      throw new ApiError('Simulation endpoint is disabled in production.', 403);
    }
    const updatedRide = RideSimulationService.advanceManual();
    if (!updatedRide) {
      throw new ApiError('No active ride found to advance.', 404);
    }
    return res.json({
      success: true,
      message: `Ride simulation advanced to status: ${updatedRide.status}`,
      ride: updatedRide,
    });
  }

  static async cancelRide(req, res) {
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const { rideId } = req.body || req.query || {};
    const target = rideId
      ? db.getActiveRide(rideId)
      : db.getAllActiveRides().find((r) => r.userId === currentUser.id);

    if (target) {
      if (target.userId && target.userId !== currentUser.id) {
        throw new ApiError('Forbidden: cannot cancel another passenger ride.', 403);
      }
      target.status = 'cancelled';
      emitRideEvent(target.id, 'ride:cancelled', { rideId: target.id, id: target.id, message: 'Ride cancelled' });
      db.removeActiveRide(target.id);
    }
    return res.json({
      success: true,
      message: 'Active ride request cancelled successfully.',
    });
  }

  static async rateRide(req, res) {
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const { id } = req.params;
    const { stars = 5, feedbackTags = [], comment = '' } = req.body;
    const activeRide = db.getActiveRide(id);

    if (activeRide && activeRide.id === id) {
      if (activeRide.userId && activeRide.userId !== currentUser.id) {
        throw new ApiError('Forbidden: cannot rate another passenger ride.', 403);
      }
      activeRide.ratingGiven = stars;
      activeRide.feedbackTags = feedbackTags;
      activeRide.comment = comment;
      activeRide.status = 'Completed';

      // Record real customer review in driver feedback directory
      if (activeRide.driver) {
        const cleanPhone = (activeRide.driver.phone || '').replace(/\D/g, '').slice(-10);
        const feedbacks = db.get('driverFeedback') || {};
        if (!feedbacks[cleanPhone]) feedbacks[cleanPhone] = [];
        feedbacks[cleanPhone].unshift({
          n: activeRide.riderName || 'Customer',
          s: Number(stars) || 5,
          c: comment || (feedbackTags.length > 0 ? feedbackTags.join(', ') : 'Smooth and safe ride.'),
          w: 'Today',
          a: activeRide.pickup || 'Pickup',
          b: activeRide.destination || 'Destination',
        });
        db.set('driverFeedback', feedbacks);
      }

      // Insert into ride history
      db.update('rides', (list) => [
        {
          id: activeRide.id,
          userId: activeRide.userId,
          date: 'Today, ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          status: 'Completed',
          category: activeRide.category,
          pickup: activeRide.pickup,
          destination: activeRide.destination,
          fare: activeRide.fare,
          distance: activeRide.distanceKm + ' km',
          duration: activeRide.durationMin + ' mins',
          driver: activeRide.driver ? activeRide.driver.name : 'Vikram Rathore',
          vehicle: activeRide.driver && activeRide.driver.vehicle ? activeRide.driver.vehicle.model : 'FG DRIVO Fleet',
          ratingGiven: stars,
          paymentMethod: activeRide.paymentMethod,
        },
        ...list,
      ]);

      db.removeActiveRide(id);
    } else {
      // Find in existing history if already concluded
      db.update('rides', (list) =>
        list.map((r) => (r.id === id ? { ...r, ratingGiven: stars, comment } : r))
      );
    }

    return res.json({
      success: true,
      message: 'Trip rating and passenger feedback recorded.',
    });
  }

  static async getRideHistory(req, res) {
    const { status } = req.query;
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const userId = currentUser.id;

    if (db.isPostgresConnected && db.pgPool && userId) {
      try {
        let sql = 'SELECT * FROM rides WHERE user_id = $1';
        const params = [userId];
        if (status) {
          sql += ' AND LOWER(status) = LOWER($2)';
          params.push(status);
        }
        sql += ' ORDER BY created_at DESC';
        const result = await db.pgPool.query(sql, params);
        const rides = result.rows.map(row => ({
          id: row.id,
          date: new Date(row.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
          status: row.status,
          category: row.category || 'FG DRIVO Sedan',
          pickup: row.pickup_name,
          pickupCoords: row.pickup_coords,
          destination: row.drop_name,
          destinationCoords: row.drop_coords,
          fare: parseFloat(row.fare),
          distance: row.distance || '0 km',
          duration: row.duration || '0 mins',
          driver: row.driver_name,
          vehicle: row.vehicle_info,
          ratingGiven: row.rating_given,
          paymentMethod: row.payment_method,
        }));
        return res.json({ rides });
      } catch (err) {
        console.warn('PostgreSQL ride history query error:', err.message);
      }
    }

    const allRides = db.get('rides') || [];
    let userRides = userId ? allRides.filter((r) => r.userId === userId) : [];
    if (status) {
      userRides = userRides.filter((r) => r.status.toLowerCase() === status.toLowerCase());
    }

    return res.json({ rides: userRides });
  }

  static async getReceipt(req, res) {
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const { id } = req.params;
    const activeRide = db.getActiveRide(id);
    const historyRides = db.get('rides') || [];
    let ride =
      (activeRide && (!activeRide.userId || activeRide.userId === currentUser.id) ? activeRide : null) ||
      historyRides.find((r) => r.id === id && (!r.userId || r.userId === currentUser.id));

    if (!ride && db.isPostgresConnected && db.pgPool) {
      try {
        const pgRes = await db.pgPool.query('SELECT * FROM rides WHERE id = $1 AND user_id = $2 LIMIT 1', [id, currentUser.id]);
        if (pgRes.rows.length > 0) {
          const row = pgRes.rows[0];
          ride = {
            id: row.id,
            userId: row.user_id,
            date: new Date(row.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
            pickup: row.pickup_name,
            destination: row.drop_name,
            distance: row.distance,
            duration: row.duration,
            driver: row.driver_name,
            vehicle: row.vehicle_info,
            fare: parseFloat(row.fare),
            paymentMethod: row.payment_method,
            paymentStatus: 'Paid',
          };
        }
      } catch (err) {
        console.warn('PostgreSQL receipt query error:', err.message);
      }
    }

    if (!ride) {
      throw new ApiError('Trip receipt not found for this account: ' + id, 404);
    }

    const parsedDist = Number(ride.distanceKm || parseFloat(ride.distance)) || 1.2;
    const parsedDur = Number(ride.durationMin || parseFloat(ride.duration)) || Math.max(4, Math.round(parsedDist * 2.8));
    const calc = calculateFare(ride.vehicleType || 'sedan', parsedDist, parsedDur);
    const storedBd = ride.fareBreakdown || calc.breakdown;
    const tipAmount = Number(ride.tipAmount) || 0;
    const baseTotal = Number(ride.fare) || storedBd.total || calc.total;
    const breakdown = {
      baseFare: Number(storedBd.baseFare ?? calc.breakdown.baseFare),
      distanceFare: Number(storedBd.distanceFare ?? calc.breakdown.distanceFare),
      timeFare: Number(storedBd.timeFare ?? calc.breakdown.timeFare),
      platformFee: Number(storedBd.platformFee ?? calc.breakdown.platformFee),
      taxes: Number(storedBd.taxes ?? calc.breakdown.taxes),
      discount: Number(storedBd.discount ?? calc.breakdown.discount),
      negotiatedAdjustment: Number(storedBd.negotiatedAdjustment || 0),
      tipAmount,
      total: Number((baseTotal + tipAmount).toFixed(2)),
    };

    return res.json({
      rideId: ride.id,
      invoiceNo: 'INV-' + ride.id.replace('RX-', '2026-'),
      date: ride.date || new Date(ride.createdAt || Date.now()).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }),
      pickup: ride.pickup,
      destination: ride.destination,
      distance: ride.distance || `${parsedDist} km`,
      duration: ride.duration || `${parsedDur} mins`,
      distanceKm: parsedDist,
      durationMin: parsedDur,
      driver: typeof ride.driver === 'object' ? ride.driver?.name : ride.driver,
      vehicle: typeof ride.vehicle === 'object' ? ride.vehicle?.model : ride.vehicle,
      breakdown,
      paymentMethod: ride.paymentMethod || 'Cash',
      paymentStatus: ride.paymentStatus || 'Paid',
      transactionId: ride.transactionId || '',
      issuedAt: new Date().toISOString(),
    });
  }

  static async createShareLink(req, res) {
    const currentUser = req.authUser || (await db.getUserFromReq(req));
    if (!currentUser || !currentUser.id) {
      throw new ApiError('Authentication required.', 401);
    }
    const { id } = req.params;
    const activeRide = db.getActiveRide(id);
    if (!activeRide || (activeRide.userId && activeRide.userId !== currentUser.id)) {
      throw new ApiError('Active ride not found for live sharing.', 404);
    }
    if (!activeRide.shareToken) {
      activeRide.shareToken = crypto.randomBytes(12).toString('hex');
      db.saveActiveRide(activeRide);
    }
    const origin = `${req.protocol}://${req.get('host')}`;
    const shareUrl = `${origin}/track/${encodeURIComponent(activeRide.shareToken)}`;
    return res.json({
      success: true,
      rideId: activeRide.id,
      shareToken: activeRide.shareToken,
      shareUrl,
      apiUrl: `${origin}/api/track/${encodeURIComponent(activeRide.shareToken)}`,
    });
  }

  static getSharedTrack(req, res) {
    const token = String(req.params?.token || '').trim();
    if (!token || token.length < 12) {
      throw new ApiError('Invalid tracking token.', 400);
    }
    const active = db.getAllActiveRides().find((r) => r.shareToken === token);
    const hist = !active ? (db.get('rides') || []).find((r) => r.shareToken === token) : null;
    const ride = active || hist;
    if (!ride) {
      throw new ApiError('Live trip link expired or not found.', 404);
    }
    const driverFirst = typeof ride.driver === 'object'
      ? String(ride.driver?.name || 'Driver').split(' ')[0]
      : String(ride.driver || 'Driver').split(' ')[0];
    return res.json({
      success: true,
      ride: {
        id: ride.id,
        status: ride.status,
        category: ride.category,
        pickup: ride.pickup,
        destination: ride.destination,
        pickupCoords: ride.pickupCoords || null,
        destinationCoords: ride.destinationCoords || null,
        distanceKm: ride.distanceKm || parseFloat(ride.distance) || null,
        durationMin: ride.durationMin || parseFloat(ride.duration) || null,
        driverFirstName: driverFirst,
        vehicleModel: ride.driver?.vehicle?.model || ride.vehicle || ride.category,
        licensePlate: ride.driver?.vehicle?.licensePlate || '',
        driverCoords: ride.telematics?.driverCoords || null,
        etaMinutes: ride.telematics?.etaMinutes || null,
        lastUpdated: ride.telematics?.lastUpdated || ride.createdAt || new Date().toISOString(),
      },
    });
  }

  static getAlgorithmDiagnostics(req, res) {
    const drivers = db.get('drivers') || [];
    const pickupCoords = { lat: 10.3644, lng: 77.9702 };
    const surge = DispatchAlgorithmService.calculateDynamicSurge(14, drivers.length);
    const optimalMatch = DispatchAlgorithmService.findOptimalCaptain(pickupCoords, 'sedan', drivers);

    return res.json({
      success: true,
      algorithms: {
        distanceEngine: 'Great-Circle Haversine Geodesic Distance Matrix',
        dispatchMatcher: 'Multi-Factor Bipartite Proximity & Rating Matching',
        surgePricing: 'Logistic Sigmoid Supply-Demand Equilibrium Curve',
        trajectorySmoothing: 'Catmull-Rom Cubic Spline GPS Interpolation',
      },
      currentSurge: surge,
      pickupReference: { name: 'Dindigul Railway Junction', coords: pickupCoords },
      optimalDispatchTest: optimalMatch,
      activeCaptainsCount: drivers.length,
      timestamp: new Date().toISOString(),
    });
  }
}
