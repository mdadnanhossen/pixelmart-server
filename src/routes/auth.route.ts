
import { toNodeHandler } from "better-auth/node";
import { auth } from "../config/auth.js";
import express from "express";

const router = express.Router();

router.all("/{*any}", toNodeHandler(auth));

export default router;
