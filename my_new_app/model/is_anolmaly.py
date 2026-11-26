def is_anomaly(df_new, threshold=None):
    # Boolean flag per row: True = transaction should be sent for audit review.
    if threshold is None:
        threshold = artifact['anomaly_threshold']
    return score_transaction(df_new) >= threshold