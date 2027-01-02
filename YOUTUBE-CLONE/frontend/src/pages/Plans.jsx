import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
    createPaymentOrder,
    getPaymentPlans,
    getSubscriptionDashboard,
    submitUpiReference
} from "../services/paymentService";
import "./Plans.css";

const planNames = ["free", "bronze", "silver", "gold"];
const billingPeriods = [
    { period: "monthly", label: "Monthly" },
    { period: "quarterly", label: "Quarterly" },
    { period: "yearly", label: "Yearly" }
];

const formatPrice = (amount, currency) => {
    if (amount === null || amount === undefined) return "Not configured";
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency
    }).format(amount / 100);
};

function Plans() {
    const { user } = useAuth();
    const [plans, setPlans] = useState([]);
    const [currency, setCurrency] = useState("INR");
    const [period, setPeriod] = useState("monthly");
    const [currentPlan, setCurrentPlan] = useState("free");
    const [selectedPlan, setSelectedPlan] = useState("");
    const [loading, setLoading] = useState(true);
    const [busyPlan, setBusyPlan] = useState("");
    const [manualOrder, setManualOrder] = useState(null);
    const [utr, setUtr] = useState("");
    const [submittingReference, setSubmittingReference] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    useEffect(() => {
        let active = true;
        getPaymentPlans()
            .then((result) => {
                if (!active) return;
                setPlans(result.plans || []);
                setCurrency(result.currency || "INR");
            })
            .catch((requestError) => {
                if (active) setError(requestError.message || "Unable to load plans");
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        if (user) {
            getSubscriptionDashboard(user)
                .then((dashboard) => {
                    if (active) setCurrentPlan(dashboard?.subscription?.plan || "free");
                })
                .catch((requestError) => {
                    if (active) setError(requestError.message || "Unable to load your subscription");
                });
        } else {
            setCurrentPlan("free");
        }

        return () => {
            active = false;
        };
    }, [user]);

    const startCheckout = async (plan) => {
        if (!user) {
            setError("Sign in before purchasing a plan.");
            return;
        }

        setBusyPlan(`${plan.plan}-${period}`);
        setError("");
        setSuccess("");

        try {
            const order = await createPaymentOrder(plan.plan, period, user);
            setManualOrder(order);
            setUtr("");
        } catch (checkoutError) {
            setError(checkoutError.message || "Unable to prepare UPI payment");
        } finally {
            setBusyPlan("");
        }
    };

    const submitReference = async (event) => {
        event.preventDefault();
        if (!manualOrder || !user) return;
        setSubmittingReference(true);
        setError("");
        setSuccess("");
        try {
            const result = await submitUpiReference(manualOrder.orderId, utr, user);
            setSuccess(result.message);
            setManualOrder(null);
            setUtr("");
        } catch (referenceError) {
            setError(referenceError.message || "Unable to submit UPI reference");
        } finally {
            setSubmittingReference(false);
        }
    };

    const getPlanPeriod = (plan) =>
        plan.periods?.find((item) => item.period === period);
    const selectedPlanDetails = plans.find((plan) => plan.plan === selectedPlan);
    const selectedPeriodDetails = selectedPlanDetails && getPlanPeriod(selectedPlanDetails);

    return (
        <main className="plans-page">
            <header className="plans-heading">
                <span className="downloads-eyebrow">MEMBERSHIP</span>
                <h1>Plans for every viewer</h1>
                <p>Pay with Google Pay or another UPI app. Membership activates after your payment is reviewed.</p>
            </header>

            {error && <p className="plans-message plans-error" role="alert">{error}</p>}
            {success && <p className="plans-message plans-success" role="status">{success}</p>}

            {user && (
                <p className="plans-dashboard-link">
                    Current plan: <strong>{currentPlan}</strong>
                    {" · "}
                    <Link to="/profile/subscription">Manage subscription and billing</Link>
                </p>
            )}

            <div className="billing-period-picker" role="group" aria-label="Billing period">
                {billingPeriods.map((item) => (
                    <button
                        key={item.period}
                        type="button"
                        aria-pressed={period === item.period}
                        className={period === item.period ? "selected" : ""}
                        onClick={() => {
                            setPeriod(item.period);
                            setManualOrder(null);
                        }}
                    >
                        {item.label}
                    </button>
                ))}
            </div>

            {loading ? (
                <p className="plans-message">Loading plans...</p>
            ) : plans.length === 0 ? (
                <p className="plans-message">Plans are temporarily unavailable.</p>
            ) : (
                <section className="plan-grid" aria-label="Available subscription plans">
                    {planNames.map((name) => {
                        const plan = plans.find((item) => item.plan === name);
                        if (!plan) return null;
                        const price = name === "free" ? null : getPlanPeriod(plan);

                        return (
                            <article
                                className={`plan-card plan-${name} ${selectedPlan === name ? "plan-selected" : ""}`}
                                key={name}
                            >
                                <span className="plan-name">{name}</span>
                                <h2>{name === "free" ? "Free" : formatPrice(price?.amount, currency)}</h2>
                                <p>{name === "free" ? "No charge" : `${period} · ${price?.months || ""} month${price?.months === 1 ? "" : "s"}`}</p>
                                <ul className="plan-feature-list">
                                    {plan.features?.map((feature) => <li key={feature}>{feature}</li>)}
                                </ul>
                                {name === "free" ? (
                                    <span className="plan-current-label">
                                        {currentPlan === "free" ? "Your current plan" : "Included"}
                                    </span>
                                ) : null}
                                <button
                                    type="button"
                                    className="plan-select-button"
                                    aria-pressed={selectedPlan === name}
                                    disabled={Boolean(busyPlan)}
                                    onClick={() => {
                                        setSelectedPlan(name);
                                        setError("");
                                        setManualOrder(null);
                                    }}
                                >
                                    {selectedPlan === name ? "Selected" : `Select ${name}`}
                                </button>
                            </article>
                        );
                    })}
                </section>
            )}

            {selectedPlanDetails && (
                <section className="selected-plan-panel" aria-live="polite">
                    <div>
                        <span className="plan-name">Selected plan</span>
                        <h2>{selectedPlanDetails.plan}</h2>
                        <p>
                            {selectedPlan === "free"
                                ? "Free access is included."
                                : `${formatPrice(selectedPeriodDetails?.amount, currency)} · ${period}`}
                        </p>
                    </div>
                    {selectedPlan === "free" ? (
                        <p>This plan is already available without checkout.</p>
                    ) : !user ? (
                        <Link className="primary-btn" to="/login">Sign in to continue</Link>
                    ) : selectedPeriodDetails?.checkoutEnabled ? (
                        <button
                            type="button"
                            className="primary-btn"
                            disabled={Boolean(busyPlan)}
                            onClick={() => startCheckout(selectedPlanDetails)}
                        >
                            {busyPlan
                                ? "Preparing UPI details..."
                                : currentPlan === selectedPlan
                                    ? `Continue to renew ${selectedPlan}`
                                    : `Continue with ${selectedPlan}`}
                        </button>
                    ) : (
                        <p className="plans-checkout-unavailable" role="status">
                            To enable Google Pay and UPI checkout, configure <code>UPI_VPA</code> and <code>UPI_PAYEE_NAME</code> in the backend environment, then restart or redeploy the backend.
                        </p>
                    )}
                </section>
            )}

            {manualOrder && (
                <section className="upi-payment-panel" aria-labelledby="upi-payment-title">
                    <div className="upi-payment-heading">
                        <div>
                            <span className="plan-name">Manual UPI payment</span>
                            <h2 id="upi-payment-title">Pay {formatPrice(manualOrder.amount, manualOrder.currency)}</h2>
                            <p>{manualOrder.plan} · {manualOrder.billingPeriod} · Invoice {manualOrder.invoiceNumber}</p>
                        </div>
                        <button type="button" className="upi-cancel-button" onClick={() => setManualOrder(null)}>Close</button>
                    </div>
                    <div className="upi-payment-details">
                        <p>Payee <strong>{manualOrder.payeeName}</strong></p>
                        <p>UPI ID <code>{manualOrder.upiVpa}</code></p>
                        <p>Reference <code>{manualOrder.orderId}</code></p>
                    </div>
                    <div className="upi-payment-actions">
                        <a className="upi-open-button" href={manualOrder.googlePayLink}>Pay with Google Pay</a>
                        <a className="upi-open-button upi-open-button-secondary" href={manualOrder.upiLink}>Use another UPI app</a>
                    </div>
                    <form className="upi-reference-form" onSubmit={submitReference}>
                        <label htmlFor="upi-utr">After paying, enter the transaction reference (UTR)</label>
                        <div>
                            <input
                                id="upi-utr"
                                value={utr}
                                onChange={(event) => setUtr(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 40))}
                                pattern="[A-Za-z0-9]{8,40}"
                                minLength={8}
                                maxLength={40}
                                autoComplete="off"
                                required
                                placeholder="UPI transaction reference"
                            />
                            <button type="submit" className="primary-btn" disabled={submittingReference}>
                                {submittingReference ? "Submitting..." : "Submit for review"}
                            </button>
                        </div>
                    </form>
                    <p className="upi-review-notice">
                        Google Pay opens directly on Android. If it is unavailable, choose another UPI app. Your plan stays unchanged until an administrator confirms the payment; submit a reference only after the transfer succeeds.
                    </p>
                </section>
            )}

            {!loading && !plans.some((plan) =>
                plan.periods?.some((item) => item.period === period && item.checkoutEnabled)
            ) && (
                <p className="plans-configuration">
                    Google Pay and UPI checkout require a merchant UPI ID in the backend environment.
                </p>
            )}

            <section className="comparison-section">
                <h2>Compare membership benefits</h2>
                <div className="comparison-scroll">
                    <table className="plan-comparison">
                        <thead>
                            <tr>
                                <th scope="col">Benefit</th>
                                {planNames.map((name) => <th scope="col" key={name}>{name}</th>)}
                            </tr>
                        </thead>
                        <tbody>
                            <tr><th scope="row">Downloads per day</th>{plans.map((plan) => <td key={plan.plan}>{plan.downloadsPerDay}</td>)}</tr>
                            <tr><th scope="row">Maximum streaming quality</th>{plans.map((plan) => <td key={plan.plan}>{plan.maxQuality}p</td>)}</tr>
                            <tr><th scope="row">Premium video access</th>{plans.map((plan) => <td key={plan.plan}>{plan.plan === "free" ? "Limited previews" : plan.plan === "bronze" ? "Bronze" : plan.plan === "silver" ? "Bronze + Silver" : "All tiers"}</td>)}</tr>
                            <tr><th scope="row">Ad-free viewing</th>{plans.map((plan) => <td key={plan.plan}>{["silver", "gold"].includes(plan.plan) ? "Included" : "—"}</td>)}</tr>
                            <tr><th scope="row">Premium courses</th>{plans.map((plan) => <td key={plan.plan}>{["silver", "gold"].includes(plan.plan) ? "Included" : "—"}</td>)}</tr>
                            <tr><th scope="row">Priority content and streaming</th>{plans.map((plan) => <td key={plan.plan}>{plan.plan === "gold" ? "Highest priority" : plan.plan === "bronze" ? "Selected content" : "—"}</td>)}</tr>
                            <tr><th scope="row">Renewal</th>{plans.map((plan) => <td key={plan.plan}>{plan.plan === "free" ? "No payment" : "Manual, no auto-charge"}</td>)}</tr>
                        </tbody>
                    </table>
                </div>
            </section>

            <p className="plans-configuration">
                UPI references are reviewed by an administrator before features are enabled. Upgrades start immediately and replace the current term; renewals extend the current term; downgrades take effect after the current term. No plan is automatically charged.
            </p>
            <p className="plans-configuration"><Link to="/admin/payments">Payment administrator? Review UPI submissions</Link></p>
        </main>
    );
}

export default Plans;
