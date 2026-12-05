CREATE TABLE IF NOT EXISTS Saved_Route_Recommendation (
    route_id INT PRIMARY KEY,
    window_id INT NOT NULL,
    avg_fare DECIMAL(10,2) NOT NULL,
    observation_count INT NOT NULL,
    cheapest_airline_id INT,
    FOREIGN KEY (route_id) REFERENCES Saved_Route(route_id) ON DELETE CASCADE,
    FOREIGN KEY (window_id) REFERENCES Booking_Window(window_id),
    FOREIGN KEY (cheapest_airline_id) REFERENCES Airlines(airline_id)
);

DELIMITER //

CREATE PROCEDURE refresh_route_recommendation(IN p_route_id INT)
BEGIN
    DECLARE v_window_id INT;
    DECLARE v_avg_fare DECIMAL(10,2);
    DECLARE v_observations INT;
    DECLARE v_cheapest_airline INT;

    -- Query 3: cheapest booking window for the saved route.
    SELECT b.window_id, AVG(f.fare), COUNT(f.fare)
    INTO v_window_id, v_avg_fare, v_observations
    FROM Saved_Route r
    JOIN Fare_Prices f ON f.origin_airport = r.origin_airport
                     AND f.destination_airport = r.destination_airport
    JOIN Booking_Window b ON DATEDIFF(f.departure_date, f.search_date)
                           BETWEEN b.min_days AND b.max_days
    WHERE r.route_id = p_route_id
      AND (r.airline_id IS NULL OR f.airline_id = r.airline_id)
    GROUP BY b.window_id
    HAVING COUNT(f.fare) >= 5
    ORDER BY AVG(f.fare), b.window_id
    LIMIT 1;

    -- Query 1: lowest-average airline across the route.
    SELECT a.airline_id
    INTO v_cheapest_airline
    FROM Saved_Route r
    JOIN Fare_Prices f ON f.origin_airport = r.origin_airport
                     AND f.destination_airport = r.destination_airport
    JOIN Airlines a ON a.airline_id = f.airline_id
    WHERE r.route_id = p_route_id
    GROUP BY a.airline_id
    HAVING COUNT(f.fare) >= 5
    ORDER BY AVG(f.fare), a.airline_id
    LIMIT 1;

    IF v_window_id IS NULL THEN
        DELETE FROM Saved_Route_Recommendation WHERE route_id = p_route_id;
    ELSE
        INSERT INTO Saved_Route_Recommendation
            (route_id, window_id, avg_fare, observation_count, cheapest_airline_id)
        VALUES
            (p_route_id, v_window_id, v_avg_fare, v_observations, v_cheapest_airline)
        ON DUPLICATE KEY UPDATE
            window_id = v_window_id,
            avg_fare = v_avg_fare,
            observation_count = v_observations,
            cheapest_airline_id = v_cheapest_airline;
    END IF;
END //

DELIMITER ;
