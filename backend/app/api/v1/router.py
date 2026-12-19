from fastapi import APIRouter

from app.api.v1 import (
    admin,
<<<<<<< HEAD
    ai_chat,
=======
    ai,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
    auth,
    budgets,
    categories,
    dashboard,
    notifications,
    reconciliation,
    reports,
    savings,
    screenshots,
    settings,
    transactions,
    voice,
)

api_router = APIRouter()
api_router.include_router(auth.router)
api_router.include_router(categories.router)
api_router.include_router(transactions.router)
api_router.include_router(dashboard.router)
api_router.include_router(savings.router)
api_router.include_router(budgets.router)
api_router.include_router(notifications.router)
api_router.include_router(screenshots.router)
api_router.include_router(reports.router)
api_router.include_router(settings.router)
api_router.include_router(voice.router)
api_router.include_router(reconciliation.router)
api_router.include_router(ai_chat.router)
api_router.include_router(admin.router)
api_router.include_router(ai.router)
