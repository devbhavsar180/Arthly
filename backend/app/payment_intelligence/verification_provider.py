"""Abstract payment verification interface for future regulated integrations.

IMPORTANT REGULATORY REALITY:
- Google Pay does NOT expose a private personal transaction database API.
- Standard payment gateways (Razorpay/Cashfree/etc.) verify ONLY payments collected
  into your own merchant account—not arbitrary personal payments to outside merchants.
- Independent bank-level verification in India requires either:
  1. RBI Account Aggregator (AA) / Sahamati ecosystem (FIU must be regulated by
     RBI, SEBI, IRDAI, or PFRDA + ReBIT specs + Sahamati-empanelled audit), OR
  2. Bank statement upload reconciliation (already built into Arthly!).
"""
from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass

from sqlalchemy.orm import Session

from app.models.reconciliation import BankStatementTransaction
from app.payment_intelligence.models import ArthlyUpiTransaction


@dataclass
class VerificationResult:
    verification_status: str
    is_independently_verified: bool
    provider: str
    message: str
    next_steps: list[str]


class PaymentVerificationProvider(ABC):
    """Plug-in interface for independent transaction verification providers."""

    name: str = "base"

    @abstractmethod
    def verify_transaction(
        self, db: Session, user_id: str, upi_tx: ArthlyUpiTransaction
    ) -> VerificationResult:
        raise NotImplementedError


class BankReconciliationVerificationProvider(PaymentVerificationProvider):
    """Checks already-imported bank statement rows in Arthly for independent verification."""

    name = "arthly_bank_reconciliation"

    def verify_transaction(
        self, db: Session, user_id: str, upi_tx: ArthlyUpiTransaction
    ) -> VerificationResult:
        # Attempt independent match against user's uploaded bank statements (UTR/ref OR exact amount + date)
        if upi_tx.transaction_reference:
            ref_match = (
                db.query(BankStatementTransaction)
                .filter(
                    BankStatementTransaction.user_id == user_id,
                    BankStatementTransaction.reference_no == upi_tx.transaction_reference,
                )
                .first()
            )
            if ref_match:
                return VerificationResult(
                    verification_status="BANK_VERIFIED",
                    is_independently_verified=True,
                    provider=self.name,
                    message="Independently matched against your uploaded bank statement reference.",
                    next_steps=[],
                )

        if upi_tx.amount is not None:
            exact_match = (
                db.query(BankStatementTransaction)
                .filter(
                    BankStatementTransaction.user_id == user_id,
                    BankStatementTransaction.raw_type == "DEBIT",
                    BankStatementTransaction.debit_amount == upi_tx.amount,
                    BankStatementTransaction.transaction_date == upi_tx.transaction_date,
                )
                .first()
            )
            if exact_match:
                return VerificationResult(
                    verification_status="BANK_VERIFIED",
                    is_independently_verified=True,
                    provider=self.name,
                    message="Independently matched by exact debit amount and date in your bank statement.",
                    next_steps=[],
                )

        return VerificationResult(
            verification_status=upi_tx.verification_status,
            is_independently_verified=False,
            provider=self.name,
            message=(
                "No independent bank confirmation found yet. Android UPI callbacks alone cannot "
                "prove settlement—upload your bank statement or Google Pay screenshot to verify."
            ),
            next_steps=[
                "Import the Google Pay / PhonePe payment screenshot to review UTR & date.",
                "Or upload a bank statement CSV/PDF in Arthly Bank Reconciliation to mark it BANK_VERIFIED.",
                "Future direct bank verification requires an RBI Account Aggregator (Sahamati) licensed FIU partner.",
            ],
        )


def get_verification_provider() -> PaymentVerificationProvider:
    return BankReconciliationVerificationProvider()
