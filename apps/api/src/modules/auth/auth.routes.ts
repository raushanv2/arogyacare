import { Router, Response } from 'express';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middleware/auth';
import { authRateLimiter } from '../../middleware/rateLimiter';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { UnauthorizedError } from '../../utils/errors';
import { loginSchema, registerDeviceTokenSchema } from './auth.schema';
import { loginUser, logoutUser, rotateRefreshToken } from './auth.service';

export const authRouter = Router();

const REFRESH_COOKIE_NAME = 'refreshToken';

function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    expires: expiresAt,
    path: `${env.API_PREFIX}/auth`,
  });
}

/**
 * @openapi
 * /auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: Authenticate user and issue JWT access + HTTP-only refresh cookie
 *     security: []
 */
authRouter.post(
  '/login',
  authRateLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;
    const result = await loginUser(email, password, req);
    setRefreshCookie(res, result.rawRefreshToken, result.expiresAt);

    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
      },
    });
  })
);

/**
 * @openapi
 * /auth/refresh:
 *   post:
 *     tags: [Auth]
 *     summary: Rotate refresh token and issue a fresh JWT access token
 *     security: []
 */
authRouter.post(
  '/refresh',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (!rawRefreshToken) {
      throw new UnauthorizedError('Missing refresh token cookie');
    }

    const result = await rotateRefreshToken(rawRefreshToken, req);
    setRefreshCookie(res, result.rawRefreshToken, result.expiresAt);

    res.json({
      success: true,
      data: {
        accessToken: result.accessToken,
        user: result.user,
      },
    });
  })
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    await logoutUser(rawRefreshToken, req);
    res.clearCookie(REFRESH_COOKIE_NAME, { path: `${env.API_PREFIX}/auth` });
    res.json({ success: true, data: { loggedOut: true } });
  })
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: req.user!.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        clinicId: true,
        clinic: { select: { id: true, name: true, code: true, gstin: true } },
        doctorProfile: {
          select: {
            id: true,
            specialization: true,
            qualification: true,
            registrationNumber: true,
            consultationFee: true,
            slotDurationMins: true,
          },
        },
      },
    });
    res.json({ success: true, data: user });
  })
);

authRouter.post(
  '/device-tokens',
  authenticate,
  validate({ body: registerDeviceTokenSchema }),
  asyncHandler(async (req, res) => {
    const { platform, token } = req.body;
    const saved = await prisma.devicePushToken.upsert({
      where: { userId_token: { userId: req.user!.userId, token } },
      update: { platform, isActive: true },
      create: { userId: req.user!.userId, platform, token },
    });
    res.status(201).json({ success: true, data: saved });
  })
);
