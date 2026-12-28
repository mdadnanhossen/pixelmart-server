
export type AdminActivityType = "product" | "seller" | "user" | "category";

export interface AdminActivity {
  id: string;
  type: AdminActivityType;
  title: string;
  description: string;
  /** ISO timestamp of the underlying record's creation */
  timestamp: string;
}

export interface AdminPendingAction {
  key: "products" | "sellers";
  title: string;
  description: string;
  count: number;
}

export interface AdminDashboardStats {
  totals: {
    users: number;
    sellers: number;
    products: number;
    categories: number;
    pendingProducts: number;
    approvedProducts: number;
    pendingSellers: number;
  };
  thisMonth: {
    users: number;
    sellers: number;
    products: number;
  };
  /**
   * No payment/order records exist in the database yet, so revenue is
   * always reported as unavailable instead of a fabricated number.
   */
  revenue: {
    available: boolean;
    total: number | null;
    reason: string;
  };
  pendingActions: AdminPendingAction[];
  activities: AdminActivity[];
}
