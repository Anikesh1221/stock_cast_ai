
# IMPORTANT: Import yfinance BEFORE TensorFlow
import yfinance as yf

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from backend.model_registry import (
    load_stock_models,
    get_stock_model,
    SUPPORTED_TICKERS
)

from backend.forecasting import forecast_stock


app = FastAPI(
    title="StockCast AI",
    description="Multi-Stock LSTM Forecasting API",
    version="2.0.0"
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup_event():
    load_stock_models()


@app.get("/")
def home():
    return {
        "message": "Welcome to StockCast AI",
        "supported_tickers": SUPPORTED_TICKERS
    }


@app.get("/health")
def health():
    return {
        "status": "healthy",
        "supported_tickers": list(SUPPORTED_TICKERS)
    }


@app.get("/forecast")
def get_forecast(
    ticker: str = Query(default="AMZN")
):

    ticker = ticker.upper()

    try:

        stock = get_stock_model(ticker)

        result = forecast_stock(
            model=stock["model"],
            scaler=stock["scaler"],
            lookback=stock["lookback"],
            ticker=ticker,
            horizon=30
        )

        return result

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
