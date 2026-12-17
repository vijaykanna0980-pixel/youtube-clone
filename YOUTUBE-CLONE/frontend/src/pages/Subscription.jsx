import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
    cancelSubscription,
    getPaymentPlans,
    getSubscriptionDashboard
} from "../services/paymentService";
import "./Subscription.css";

const dateLabel = (value) => value
    ? new Date(value).toLocaleDateString(undefined, {
        year: "numeric",
        month: "long",
        day: "numeric"
    })
    : "—";

const amountLabel = (amount, currency) => new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency || "INR"
}).format((amount || 0) / 100);

function Subscription() {
    const { user } = useAuth();
    const [dashboard, setDashboard] = useState(null);
    const [plans, setPlans] = useState([]);
    const [currency, setCurrency] = useState("INR");
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [currentTime, setCurrentTime] = useState(() => Date.now());
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    const refresh = useCallback(async () => {
        const [result, planData] = await Promise.all([
            getSubscriptionDashboard(user),
            getPaymentPlans()
        ]);
        setDashboard(result);
        setPlans(planData.plans || []);
        setCurrency(planData.currency || "INR");
    }, [user]);

    useEffect(() => {
        let active = true;
        if (!user) {
            return undefined;
        }

        Promise.all([
            getSubscriptionDashboard(user),
            getPaymentPlans()
        ])
            .then(([result, planData]) => {
                if (!active) return;
                setDashboard(result);
                setPlans(planData.plans || []);
                setCurrency(planData.currency || "INR");
            })
            .catch((requestError) => {
                if (active) setError(requestError.message || "Unable to load subscription details");
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, [user]);

    useEffect(() => {
        const timer = window.setInterval(() => setCurrentTime(Date.now()), 60000);
        return () => window.clearInterval(timer);
    }, []);

    const handleCancel = async () => {
        if (!window.confirm("Cancel this subscription at the end of its paid term? Your current access will remain available until expiry.")) {
            return;
        }
        setBusy(true);
        setError("");
        setNotice("");
        try {
            const result = await cancelSubscription(user);
            setNotice(result.message);
            await refresh();
        } catch (requestError) {
            setError(requestError.message || "Unable to cancel renewal");
        } finally {
            setBusy(false);
        }
    };

    if (!user) {
        return (
            <main className="subscription-page">
                <h1>Subscription dashboard</h1>
                <p>Sign in to see your plan, validity, and billing history.</p>
                <Link to="/login" className="subscription-button">Sign in</Link>
            </main>
        );
    }

    const subscription = dashboard?.subscription;
    const currentPlan = plans.find((item) => item.plan === subscription?.plan);
    const pendingPlan = subscription?.pendingPlan;
    const daysRemaining = subscription?.expiresAt
        ? Math.max(0, Math.ceil(
            (new Date(subscription.expiresAt).getTime() - currentTime) / 86400000
        ))
        : 0;

    return (
        <main className="subscription-page">
            <header className="subscription-heading">
                <span className="downloads-eyebrow">ACCOUNT</span>
                <h1>Subscription dashboard</h1>
                <p>Review access, renewal dates, and every subscription transaction.</p>
            </header>

            {error && <p className="subscription-alert subscription-error" role="alert">{error}</p>}
            {notice && <p className="subscription-alert subscription-notice" role="status">{notice}</p>}

            {loading ? (
                <p className="subscription-message">Loading your subscription...</p>
            ) : !dashboard ? (
                <p className="subscription-message">Subscription details are unavailable.</p>
            ) : (
                <>
                    <section className="subscription-summary">
                        <div>
                            <span className="subscription-label">Current plan</span>
                            <h2>{subscription?.plan || "Free"}</h2>
                            <p>{subscription?.plan === "free" ? "Free access" : `${daysRemaining} days remaining`}</p>
                        </div>
                        <div>
                            <span className="subscription-label">Status</span>
                            <strong>{subscription?.status || "active"}</strong>
                            <p>{subscription?.cancelAtPeriodEnd ? "Cancellation scheduled · access continues until expiry" : "Manual renewal · no automatic charges"}</p>
                        </div>
                        <div>
                            <span className="subscription-label">
                                {subscription?.plan === "free" ? "Next renewal" : "Valid through"}
                            </span>
                            <strong>{dateLabel(subscription?.expiresAt)}</strong>
                            <p>{subscription?.plan === "free" ? "Choose a paid plan to get more access" : "Renew before expiry to avoid interruption"}</p>
                        </div>
                        <div className="subscription-actions">
                            <Link to="/plans" className="subscription-button">
                                {subscription?.plan === "free" ? "Explore plans" : "Upgrade or renew"}
                            </Link>
                            {subscription?.plan !== "free" && !subscription?.cancelAtPeriodEnd && (
                                <button
                                    type="button"
                                    className="subscription-cancel"
                                    disabled={busy}
                                    onClick={handleCancel}
                                >
                                    {busy ? "Updating..." : "Cancel at expiry"}
                                </button>
                            )}
                        </div>
                    </section>

                    {pendingPlan && (
                        <section className="subscription-pending">
                            <h2>Scheduled plan change</h2>
                            <p>{pendingPlan.plan} starts {dateLabel(pendingPlan.startsAt)} and runs through {dateLabel(pendingPlan.expiresAt)}. Your current access remains unchanged until then.</p>
                        </section>
                    )}

                    <section className="subscription-features">
                        <h2>Available with {subscription?.plan || "Free"}</h2>
                        {currentPlan?.features?.length ? (
                            <ul>{currentPlan.features.map((feature) => <li key={feature}>{feature}</li>)}</ul>
                        ) : (
                            <p>Selected free videos, limited previews, and 1 daily download.</p>
                        )}
                    </section>

                    <section className="billing-history">
                        <h2>Billing history</h2>
                        {dashboard.billingHistory?.length ? (
                            <div className="billing-table-scroll">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Invoice</th>
                                            <th>Plan / period</th>
                                            <th>Amount</th>
                                            <th>Status</th>
                                            <th>Transaction</th>
                                            <th>Validity</th>
                                            <th>Receipt email</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {dashboard.billingHistory.map((payment) => (
                                            <tr key={payment._id}>
                                                <td>{payment.invoiceNumber}</td>
                                                <td>{payment.plan} / {payment.billingPeriod}<span>{payment.changeType || "new"}</span></td>
                                                <td>{amountLabel(payment.amount, payment.currency || currency)}</td>
                                                <td>
                                                    <span className={`billing-status status-${payment.status}`}>
                                                        {payment.status === "awaiting_review" ? "Awaiting UPI review" : payment.status}
                                                    </span>
                                                    {payment.failureReason && <span>{payment.failureReason}</span>}
                                                </td>
                                                <td>
                                                    <span>Order: {payment.orderId}</span>
                                                    <span>{payment.utr ? `UPI reference: ${payment.utr}` : `Payment: ${payment.paymentId || payment.lastAttemptPaymentId || "—"}`}</span>
                                                </td>
                                                <td>{dateLabel(payment.startsAt)} – {dateLabel(payment.expiresAt)}</td>
                                                <td>{payment.receiptEmailStatus || "not_sent"}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <p>No subscription payments yet. Your watch history and downloads remain separate from this billing record.</p>
                        )}
                    </section>
                </>
            )}
        </main>
    );
}

export default Subscription;
