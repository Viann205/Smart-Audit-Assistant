def engineer_features(raw):
    # Raw transaction rows -> engineered feature frame (label-free).
    fe = raw.copy()
    fe['Order_Date']    = pd.to_datetime(fe['Order_Date'], errors='coerce')
    fe['Delivery_Date'] = pd.to_datetime(fe['Delivery_Date'], errors='coerce')

    fe['lead_time_days'] = (fe['Delivery_Date'] - fe['Order_Date']).dt.days
    fe['order_month']    = fe['Order_Date'].dt.month

    fe['unit_price']       = fe['Unit_Price'].astype(float)
    fe['negotiated_price'] = fe['Negotiated_Price'].astype(float)
    fe['discount_pct']     = 1.0 - fe['Negotiated_Price'] / fe['Unit_Price']
    fe['total_value']      = fe['Quantity'] * fe['Unit_Price']
    fe['defective_rate']   = fe['Defective_Units'] / fe['Quantity']

    fe['flag_neg_over_unit']     = (fe['Negotiated_Price'] > fe['Unit_Price']).astype(int)
    fe['flag_missing_delivery']  = fe['Delivery_Date'].isna().astype(int)
    fe['flag_missing_defective'] = fe['Defective_Units'].isna().astype(int)

    # median-impute the two derived numerics that can be missing / undefined
    fe['lead_time_days'] = fe['lead_time_days'].fillna(fe['lead_time_days'].median())
    fe['defective_rate'] = fe['defective_rate'].fillna(fe['defective_rate'].median())

    drop_cols = ['Order_Date', 'Delivery_Date', 'Unit_Price', 'Negotiated_Price', 'Defective_Units']
    return fe.drop(columns=drop_cols)