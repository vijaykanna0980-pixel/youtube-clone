import { apiFetch } from "./apiClient";
import { API_ORIGIN } from "./apiOrigin";

const API = `${API_ORIGIN}/api/payments`;

const authenticatedRequest = async (path, user, { method = "POST", body } = {}) => {
    const token = await user.getIdToken();
    const response = await apiFetch(`${API}${path}`, {
        method,
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
        },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || "Payment request failed");
    }

    return data;
};

export const getPaymentPlans = async () => {
    const response = await apiFetch(`${API}/plans`);
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || "Unable to load plans");
    }

    return data;
};

export const getSubscriptionDashboard = (user) =>
    authenticatedRequest("/subscription", user, { method: "GET" });

export const createPaymentOrder = (plan, billingPeriod, user) =>
    authenticatedRequest("/orders", user, {
        body: { plan, billingPeriod }
    });

export const submitUpiReference = (orderId, utr, user) =>
    authenticatedRequest(`/orders/${encodeURIComponent(orderId)}/upi-reference`, user, {
        body: { utr }
    });

export const getPendingManualPayments = (user) =>
    authenticatedRequest("/admin/manual-payments", user, { method: "GET" });

export const reviewManualPayment = (orderId, decision, user, reason = "") =>
    authenticatedRequest(`/admin/manual-payments/${encodeURIComponent(orderId)}`, user, {
        method: "PATCH",
        body: { decision, reason }
    });

export const cancelSubscription = (user) =>
    authenticatedRequest("/subscription/cancel", user);
