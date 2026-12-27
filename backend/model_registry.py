
from pathlib import Path
import joblib

from tensorflow.keras.models import load_model


BASE_DIR = Path(__file__).resolve().parent.parent

MODEL_DIR = BASE_DIR / "artifacts" / "models"
SCALER_DIR = BASE_DIR / "artifacts" / "scalers"


MODEL_FILES = {
    "AMZN": "Amzn_lstm_model.keras",
    "AAPL": "AAPL_lstm_model.keras",
    "GOOGL": "GOOGL_lstm_model.keras",
    "NFLX": "NFLX_lstm_model.keras",
    "KO": "KO_lstm_model.keras",
    "UBER": "UBER_lstm_model.keras",
    "DIS": "DIS_lstm_model.keras",
    "MSFT": "MSFT_lstm_model.keras",
}

SCALER_FILES = {
    "AMZN": "AMZN_scaler.pkl",
    "AAPL": "AAPL_scaler.pkl",
    "GOOGL": "GOOGL_scaler.pkl",
    "NFLX": "NFLX_scaler.pkl",
    "KO": "KO_scaler.pkl",
    "UBER": "UBER_scaler.pkl",
    "DIS": "DIS_scaler.pkl",
    "MSFT": "MSFT_scaler.pkl",
}


SUPPORTED_TICKERS = list(MODEL_FILES.keys())

MODEL_REGISTRY = {}


def load_stock_models():

    for ticker in SUPPORTED_TICKERS:

        model_path = MODEL_DIR / MODEL_FILES[ticker]
        scaler_path = SCALER_DIR / SCALER_FILES[ticker]

        if not model_path.exists():
            raise FileNotFoundError(f"Model not found: {model_path}")

        if not scaler_path.exists():
            raise FileNotFoundError(f"Scaler not found: {scaler_path}")

        model = load_model(model_path)
        scaler = joblib.load(scaler_path)

        MODEL_REGISTRY[ticker] = {
            "model": model,
            "scaler": scaler,
            "lookback": model.input_shape[1]
        }

        print(f"{ticker} model loaded successfully!")


def get_stock_model(ticker):

    ticker = ticker.upper()

    if ticker not in MODEL_REGISTRY:
        raise ValueError(f"Unsupported ticker: {ticker}")

    return MODEL_REGISTRY[ticker]
