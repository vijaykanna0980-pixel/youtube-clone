import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
    getPendingManualPayments,
    reviewManualPayment
} from "../services/paymentService";
import "./AdminPayments.css";

const formatAmount = (amount, currency) => new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency
}).format(amount / 100);

function AdminPayments() {
    const { user } = useAuth();
    const [payments, setPayments] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busyOrder, setBusyOrder] = useState("");
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");

    const loadPayments = useCallback(async () => {
        if (!user) {
            setError("Sign in with an administrator account to review UPI payments.");
            setLoading(false);
            return;
        }
        try {
            setError("");
            const result = await getPendingManualPayments(user);
            setPayments(result.payments || []);
        } catch (requestError) {
            setError(requestError.message || "Unable to load payment requests.");
        } finally {
            setLoading(false);
        }
    }, [user]);

    useEffect(() => {
        loadPayments();
    }, [loadPayments]);

    const review = async (payment, decision) => {
        if (decision === "approve" && !window.confirm(
            `Confirm that ₹${(payment.amount / 100).toFixed(2)} was received for UPI reference ${payment.utr}?`
        )) return;

        const reason = decision === "reject"
            ? window.prompt("Why is this payment being rejected?", "UPI transfer could not be verified")
            : "";
        if (decision === "reject" && reason === null) return;

        setBusyOrder(payment.orderId);
        setError("");
        setMessage("");
        try {
            const result = await reviewManualPayment(payment.orderId, decision, user, reason);
            setPayments((current) => current.filter((item) => item.orderId !== payment.orderId));
            setMessage(result.message);
        } catch (reviewError) {
            setError(reviewError.message || "Unable to review this payment.");
        } finally {
            setBusyOrder("");
        }
    };

    return (
        <main className="admin-payments-page">
            <header>
                <span>ADMINISTRATION</span>
                <h1>UPI payment reviews</h1>
                <p>Verify the transfer in your bank or UPI app before approving a subscription.</p>
            </header>

            {error && <p className="admin-payment-message is-error" role="alert">{error}</p>}
            {message && <p className="admin-payment-message is-success" role="status">{message}</p>}

            {loading ? (
                <p className="admin-payment-empty">Loading payment requests…</p>
            ) : payments.length === 0 && !error ? (
                <p className="admin-payment-empty">No UPI payments are waiting for review.</p>
            ) : (
                <div className="admin-payment-list">
                    {payments.map((payment) => (
                        <article className="admin-payment-card" key={payment.orderId}>
                            <div className="admin-payment-summary">
                                <div>
                                    <span className="admin-payment-plan">{payment.plan} · {payment.billingPeriod}</span>
                                    <h2>{formatAmount(payment.amount, payment.currency)}</h2>
                                    <p>{payment.userId?.name || "Unknown user"} · {payment.userId?.email || "No email"}</p>
                                </div>
                                <time dateTime={payment.utrSubmittedAt}>
                                    {payment.utrSubmittedAt ? new Date(payment.utrSubmittedAt).toLocaleString() : "Submission time unavailable"}
                                </time>
                            </div>
                            <dl>
                                <div><dt>Invoice</dt><dd>{payment.invoiceNumber}</dd></div>
                                <div><dt>Order</dt><dd>{payment.orderId}</dd></div>
                                <div><dt>UPI reference</dt><dd>{payment.utr}</dd></div>
                            </dl>
                            <div className="admin-payment-actions">
                                <button
                                    type="button"
                                    disabled={Boolean(busyOrder)}
                                    onClick={() => review(payment, "approve")}
                                >
                                    {busyOrder === payment.orderId ? "Reviewing…" : "Confirm payment"}
                                </button>
                                <button
                                    type="button"
                                    className="admin-payment-reject"
                                    disabled={Boolean(busyOrder)}
                                    onClick={() => review(payment, "reject")}
                                >
                                    Reject
                                </button>
                            </div>
                        </article>
                    ))}
                </div>
            )}

            <Link className="admin-payments-back" to="/plans">Back to plans</Link>
        </main>
    );
}

export default AdminPayments;
