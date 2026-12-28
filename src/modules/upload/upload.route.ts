
import express, { NextFunction, Response } from "express";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  authenticate,
  authorize,
  type AuthenticatedRequest,
} from "../../middlewares/auth.middleware.js";
import { FILE_EXTENSIONS } from "../product/product.validation.js";
import env from "../../config/env.js";

const router = express.Router();

// Maximum raw file size in bytes (keep in sync with the client-side limit)
const MAX_FILE_BYTES = 100 * 1024 * 1024;

// <repo>/uploads/product-files — resolved relative to this module so it
// works both from src/ (tsx) and dist/ (compiled build)
const UPLOAD_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../uploads/product-files"
);

// HTTP error understood by the centralized global error handler
const httpError = (
  statusCode: number,
  message: string
): Error & { statusCode: number } => {
  const error = new Error(message) as Error & { statusCode: number };
  error.statusCode = statusCode;
  return error;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * POST /api/v1/uploads/product-file
 * Seller only. Stores the digital product file on the server and returns
 * the public URL that goes into `productFile.url` of the product payload.
 *
 * Body (JSON): { fileName: string, data: string /* base64 *\/ }
 * Response:    { success, message, data: { url, publicId, fileName, size } }
 */
router.post(
  "/product-file",
  authenticate,
  authorize("Seller"),
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!isRecord(req.body)) {
        throw httpError(400, "Invalid request body.");
      }

      const { fileName, data } = req.body;

      if (typeof fileName !== "string" || !fileName.trim()) {
        throw httpError(400, "File name is required.");
      }

      if (typeof data !== "string" || !data) {
        throw httpError(400, "File data is missing.");
      }

      // Accept both plain base64 and data URL payloads
      const commaIndex = data.indexOf(",");
      const base64 =
        data.startsWith("data:") && commaIndex > 0
          ? data.slice(commaIndex + 1)
          : data;

      // Reject obviously oversized payloads before decoding
      const maxEncodedLength = Math.ceil((MAX_FILE_BYTES / 3) * 4) + 4;
      if (base64.length > maxEncodedLength) {
        throw httpError(
          413,
          "File is too large. The maximum allowed size is 100 MB."
        );
      }

      // Extension whitelist — identical to the product validation schema
      const extension = path
        .extname(fileName.trim())
        .replace(/^\./, "")
        .toLowerCase();

      if (!extension || !FILE_EXTENSIONS.includes(extension)) {
        throw httpError(
          400,
          "Unsupported product file format. Supported: zip, rar, 7z, pdf, psd, ai, doc, docx, epub, mp3, mp4 and similar."
        );
      }

      const buffer = Buffer.from(base64, "base64");

      if (buffer.length === 0) {
        throw httpError(400, "The file is empty or could not be read.");
      }

      if (buffer.length > MAX_FILE_BYTES) {
        throw httpError(
          413,
          "File is too large. The maximum allowed size is 100 MB."
        );
      }

      await mkdir(UPLOAD_DIR, { recursive: true });

      // Never trust the client file name for the stored path
      const storedName = `${randomUUID()}.${extension}`;
      await writeFile(path.join(UPLOAD_DIR, storedName), buffer, {
        flag: "wx",
      });

      // Absolute URL built from configuration — NOT from the request Host
      // header, so a spoofed Host can never poison the stored URL.
      const url = `${env.PUBLIC_API_URL}/uploads/product-files/${storedName}`;

      res.status(201).json({
        success: true,
        message: "File uploaded successfully.",
        data: {
          url,
          // publicId matches derivePublicId(url) used by the product payload
          publicId: storedName,
          fileName: fileName.trim(),
          size: buffer.length,
        },
      });
    } catch (error) {
      next(error);
    }
  }
);

export const UploadRoutes = router;
