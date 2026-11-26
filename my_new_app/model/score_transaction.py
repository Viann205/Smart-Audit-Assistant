def score_transaction(df_new):
    # Ensembled anomaly score (0-1, higher = more anomalous) for raw rows.
    Xs = engineer_features(df_new)
    Xs = pd.get_dummies(Xs, columns=['Department', 'Supplier', 'Item_Category',
                                     'Order_Status', 'Procurement_Method'], dtype='float64')
    Xs = Xs.reindex(columns=artifact['feature_names'], fill_value=0.0)
    Xs = artifact['scaler'].transform(Xs.values)
    cols = []
    for m in ['IsolationForest', 'LocalOutlierFactor', 'EllipticEnvelope', 'OneClassSVM']:
        s = -artifact['detectors'][m].decision_function(Xs)
        mn, mx = artifact['norm_params'][m]
        cols.append((s - mn) / (mx - mn))
    return pd.Series(np.mean(cols, axis=0), index=df_new.index)