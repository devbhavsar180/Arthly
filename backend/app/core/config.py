from functools import lru_cache
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "My Expense Tracker API"
    APP_ENV: str = "development"
    DATABASE_URL: str = (
        "postgresql+psycopg://expense_user:change_me_strong_password@localhost:5432/expense_tracker"
    )

    JWT_SECRET_KEY: str = "dev-only-change-in-production-min-32-bytes-key-0123456789"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    RESET_TOKEN_EXPIRE_MINUTES: int = 30

    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,http://localhost:8081"

    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""

    # Local/Demo Mobile OTP Settings (application-based only, no external SMS provider)
    OTP_EXPIRE_MINUTES: int = 5
    OTP_RESEND_COOLDOWN_SECONDS: int = 15
    OTP_MAX_ATTEMPTS: int = 5
    OTP_RATE_LIMIT_PER_HOUR: int = 15
    DEV_TEST_OTP: str = ""
    ALLOW_DEV_TEST_OTP: bool = False
    SMS_PROVIDER: str = "local"  # local application-based demo OTP only
    TWILIO_ACCOUNT_SID: str = ""
    TWILIO_AUTH_TOKEN: str = ""
    TWILIO_FROM_NUMBER: str = ""
    FAST2SMS_API_KEY: str = ""
    MSG91_AUTH_KEY: str = ""
    MSG91_TEMPLATE_ID: str = ""

    # Internal Arthly OCR & AI Assistant Settings (100% Local / Zero External AI APIs)
    OCR_SPACE_API_KEY: str = ""
    AI_RATE_LIMIT_PER_MINUTE: int = 30
    AI_MAX_HISTORY_TURNS: int = 10
    AI_RETENTION_DAYS: int = 90
    AI_ENABLE_ML_ENGINE: bool = True

    # Optional Admin Bootstrap (set via environment variables in deployment)
    ADMIN_BOOTSTRAP_EMAIL: str = ""
    ADMIN_BOOTSTRAP_PASSWORD: str = ""
    ADMIN_BOOTSTRAP_MOBILE: str = ""
    ADMIN_BOOTSTRAP_NAME: str = "Arthly Admin"

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]
        return origins or ["http://localhost:3000"]


@lru_cache
def get_settings() -> Settings:
    return Settings()
