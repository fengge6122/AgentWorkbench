"""Shared test data."""

import pandas as pd
import pytest


@pytest.fixture
def valid_frame() -> pd.DataFrame:
    """Return a small dataframe matching the published AI4I schema."""
    return pd.DataFrame(
        {
            "UDI": [1, 2, 3],
            "Product ID": ["M00001", "L00002", "H00003"],
            "Type": ["M", "L", "H"],
            "Air temperature [K]": [298.1, 298.2, 298.3],
            "Process temperature [K]": [308.6, 308.7, 308.8],
            "Rotational speed [rpm]": [1551, 1408, 1498],
            "Torque [Nm]": [42.8, 46.3, 49.4],
            "Tool wear [min]": [0, 3, 5],
            "Machine failure": [0, 1, 0],
            "TWF": [0, 0, 0],
            "HDF": [0, 0, 0],
            "PWF": [0, 1, 0],
            "OSF": [0, 0, 1],
            "RNF": [0, 0, 0],
        }
    )
