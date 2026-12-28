
import { NextFunction, Request, Response } from "express";
import { AdminService } from "./admin.service.js";

// Admin: aggregated dashboard statistics (real counts, pending work,
// recent activity feed). Revenue is reported as unavailable until a
// payments module exists.
const getDashboardStats = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await AdminService.getDashboardStats();

    res.status(200).json({
      success: true,
      message: "Dashboard stats retrieved successfully.",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const AdminController = {
  getDashboardStats,
};
