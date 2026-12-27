
import numpy as np
import pandas as pd
import yfinance as yf


def forecast_stock(model, scaler, lookback, ticker="AMZN", horizon=30):

    # Download recent historical data
    stock_data = yf.download(
        ticker,
        period="2y",
        interval="1d",
        auto_adjust=True,
        progress=False
    )

    if stock_data.empty:
        raise ValueError("Unable to download stock data.")

    # Extract closing prices
    close_prices = stock_data["Close"]

    # Handle possible multi-index columns
    if isinstance(close_prices, pd.DataFrame):
        close_prices = close_prices.iloc[:, 0]

    close_prices = close_prices.dropna()

    if len(close_prices) < lookback:
        raise ValueError("Not enough historical data for forecasting.")

    # Scale historical prices
    scaled_prices = scaler.transform(
        close_prices.values.reshape(-1, 1)
    )

    # Select last lookback observations
    current_sequence = scaled_prices[-lookback:].reshape(1, lookback, 1)

    predictions = []

    # Recursive forecasting
    for _ in range(horizon):

        predicted_value = model.predict(
            current_sequence,
            verbose=0
        )

        predictions.append(predicted_value[0, 0])

        # Update sequence
        current_sequence = np.concatenate(
            [
                current_sequence[:, 1:, :],
                predicted_value.reshape(1, 1, 1)
            ],
            axis=1
        )

    # Convert predictions to original price scale
    predictions = scaler.inverse_transform(
        np.array(predictions).reshape(-1, 1)
    ).flatten()

    forecast_df = pd.DataFrame({
        "Forecast_Day": range(1, horizon + 1),
        "Predicted_Close": predictions
    })

    return {
        "ticker": ticker,
        "last_date": str(close_prices.index[-1].date()),
        "last_close": float(close_prices.iloc[-1]),
        "forecast": forecast_df.to_dict(orient="records")
    }
