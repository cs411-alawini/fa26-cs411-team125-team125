"""A local API that retrieves five airports from Cloud SQL."""

import os
import secrets
from decimal import Decimal, InvalidOperation
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, jsonify, request, session
from flask_cors import CORS
import pymysql


def create_app(username, password):
    app = Flask(__name__)
    app.config.update(
        SECRET_KEY=os.environ.get("FLASK_SECRET_KEY") or secrets.token_hex(32),
        SESSION_COOKIE_SAMESITE="Lax",
    )
    origins = os.environ.get(
        "FRONTEND_ORIGINS",
        "http://localhost:5173,http://localhost:3000,http://127.0.0.1:5173,http://127.0.0.1:3000",
    ).split(",")
    allowed_origins = [origin.strip() for origin in origins]
    CORS(app, resources={
        r"/api/login$": {"origins": allowed_origins, "supports_credentials": True},
        r"/api/session$": {"origins": allowed_origins, "supports_credentials": True},
        r"/api/saved-routes$": {"origins": allowed_origins, "supports_credentials": True},
        r"/api/saved-routes/[0-9]+$": {"origins": allowed_origins, "supports_credentials": True},
        r"/api/.*": {"origins": allowed_origins},
    })

    def connect_db():
        return pymysql.connect(
            host="127.0.0.1",
            port=3307,
            user=username,
            password=password,
            database="cs411_project",
            cursorclass=pymysql.cursors.DictCursor,
            connect_timeout=10,
            read_timeout=15,
        )

    @app.post("/api/users")
    def create_user():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify(error="Expected a JSON object"), 400
        fields = ("username", "email", "password", "airport_home")
        for field in fields:
            value = payload.get(field)
            if not isinstance(value, str) or not value.strip():
                return jsonify(error=f"{field} is required"), 400
        username = payload["username"].strip()
        email = payload["email"].strip()
        airport_home = payload["airport_home"].strip().upper()
        password = payload["password"]
        try:
            with connect_db() as connection, connection.cursor() as cursor:
                cursor.execute(
                    """
                    INSERT INTO Users (username, email, password_hash, airport_home)
                    VALUES (%s, %s, %s, %s)
                    """,
                    (username, email, password, airport_home),
                )
                user_id = cursor.lastrowid
                connection.commit()
        except pymysql.MySQLError:
            app.logger.error("User insert failed")
            return jsonify(error="Failed to create user"), 503
        return jsonify(user_id=user_id), 201

    @app.post("/api/login")
    def login():
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify(error="Expected a JSON object"), 400
        email = payload["email"]
        password = payload["password"]
        if not isinstance(email, str) or not email.strip():
            return jsonify(error="Email is required"), 400
        if not isinstance(password, str) or not password.strip():
            return jsonify(error="Password is required"), 400

        try:
            with connect_db() as connection, connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT user_id, username, password_hash
                    FROM Users
                    WHERE email = %s
                    LIMIT 2
                    """,
                    (email.strip(),),
                )
                users = cursor.fetchall()
        except pymysql.MySQLError:
            app.logger.error("Login lookup failed")
            return jsonify(error="Could not sign in"), 503

        if len(users) != 1:
            return jsonify(error="Invalid email or password"), 401
        user = users[0]
        if user["password_hash"] != password:
            return jsonify(error="Invalid email or password"), 401

        session.clear()
        session["user_id"] = user["user_id"]
        return jsonify(user_id=user["user_id"], username=user["username"])

    @app.get("/api/session")
    def current_session():
        user_id = session.get("user_id")
        if user_id is None:
            return jsonify(user=None)
        try:
            with connect_db() as connection, connection.cursor() as cursor:
                cursor.execute("SELECT user_id, username FROM Users WHERE user_id = %s", (user_id,))
                user = cursor.fetchone()
        except pymysql.MySQLError:
            app.logger.error("Session user lookup failed")
            return jsonify(error="Could not check sign-in status"), 503
        if user is None:
            session.clear()
        return jsonify(user=user)

    @app.delete("/api/session")
    def sign_out():
        session.clear()
        return "", 204

    @app.get("/api/saved-routes")
    def list_saved_routes():
        user_id = session.get("user_id")
        if user_id is None:
            return jsonify(error="Sign in to see your saved routes"), 401

        try:
            with connect_db() as connection, connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT r.route_id, r.origin_airport, r.destination_airport,
                           r.target_price, r.note, a.airline_name,
                           b.label AS recommended_window, b.min_days, b.max_days,
                           rec.avg_fare AS recommended_avg_fare, rec.observation_count,
                           cheapest.airline_name AS cheapest_airline
                    FROM Saved_Route r
                    LEFT JOIN Airlines a ON a.airline_id = r.airline_id
                    LEFT JOIN Saved_Route_Recommendation rec ON rec.route_id = r.route_id
                    LEFT JOIN Booking_Window b ON b.window_id = rec.window_id
                    LEFT JOIN Airlines cheapest ON cheapest.airline_id = rec.cheapest_airline_id
                    WHERE r.user_id = %s
                    ORDER BY r.created_at DESC, r.route_id DESC
                    """,
                    (user_id,),
                )
                return jsonify(cursor.fetchall())
        except pymysql.MySQLError:
            app.logger.error("Saved route lookup failed")
            return jsonify(error="Could not load saved routes"), 503

    @app.post("/api/saved-routes")
    def create_saved_route():
        user_id = session.get("user_id")
        if user_id is None:
            return jsonify(error="Sign in to save a route"), 401

        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify(error="Expected a JSON object"), 400

        origin = str(payload["origin_airport"]).strip().upper()
        destination = str(payload["destination_airport"]).strip().upper()
        if not origin or not destination:
            return jsonify(error="Origin and destination are required"), 400
        if origin == destination:
            return jsonify(error="Origin and destination must be different"), 400

        airline_id = payload["airline_id"]
        if airline_id is not None and type(airline_id) is not int:
            return jsonify(error="Choose a valid airline"), 400

        try:
            price = Decimal(str(payload["target_price"]))
        except InvalidOperation:
            return jsonify(error="Enter a positive target price"), 400
        if not price.is_finite() or price <= 0:
            return jsonify(error="Enter a positive target price"), 400

        note = str(payload.get("note") or "").strip() or None

        try:
            with connect_db() as connection, connection.cursor() as cursor:
                cursor.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
                connection.begin()
                cursor.execute(
                    """
                    INSERT INTO Saved_Route
                        (user_id, origin_airport, destination_airport, airline_id,
                         target_price, note, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, UTC_TIMESTAMP())
                    """,
                    (user_id, origin, destination, airline_id, price, note),
                )
                route_id = cursor.lastrowid
                cursor.execute("CALL refresh_route_recommendation(%s)", (route_id,))
                while cursor.nextset():
                    pass
                connection.commit()
        except pymysql.MySQLError as error:
            if error.args and error.args[0] == 1452:
                return jsonify(error="Choose existing airports and airline"), 400
            if error.args and error.args[0] == 3819:
                return jsonify(error="Enter a target price of at least $0.01"), 400
            app.logger.error("Saved route insert failed")
            return jsonify(error="Could not save route"), 503

        return jsonify(route_id=route_id), 201

    @app.patch("/api/saved-routes/<int:route_id>")
    def edit_saved_route(route_id):
        user_id = session.get("user_id")
        if user_id is None:
            return jsonify(error="Sign in to edit a saved route"), 401

        payload = request.get_json()

        with connect_db() as connection, connection.cursor() as cursor:
            cursor.execute(
                """
                UPDATE Saved_Route
                SET target_price = %s, note = %s
                WHERE route_id = %s AND user_id = %s
                """,
                (payload["target_price"], payload["note"], route_id, user_id),
            )
            connection.commit()

        return "", 204

    @app.delete("/api/saved-routes/<route_id>")
    def delete_saved_route(route_id):
        user_id = session.get("user_id")
        if user_id is None:
            return jsonify(error="Sign in to delete a saved route"), 401

        try:
            with connect_db() as connection, connection.cursor() as cursor:
                connection.begin()
                cursor.execute(
                    "DELETE FROM Saved_Route WHERE route_id = %s AND user_id = %s",
                    (route_id, user_id),
                )
                if cursor.rowcount == 0:
                    connection.rollback()
                    return jsonify(error="Saved route not found"), 404
                connection.commit()
        except pymysql.MySQLError:
            app.logger.error("Saved route delete failed")
            return jsonify(error="Could not delete saved route"), 503
        return "", 204

    @app.get("/api/airports")
    def search_airports():
        keyword = request.args.get("q", "").strip()
        if not keyword:
            return jsonify([])

        pattern = f"%{keyword}%"
        try:
            with connect_db() as connection, connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT airport_code, aiport_name AS airport_name, city
                    FROM Airports
                    WHERE airport_code LIKE %s
                       OR aiport_name LIKE %s
                       OR city LIKE %s
                    ORDER BY airport_code
                    LIMIT 10
                    """,
                    (pattern, pattern, pattern),
                )
                return jsonify(cursor.fetchall())
        except pymysql.MySQLError:
            app.logger.error("Airport search failed")
            return jsonify(error="Could not search airports"), 503

    @app.get("/api/airlines")
    def get_airlines():
        try:
            connection = connect_db()
            with connection.cursor() as cursor:
                cursor.execute(
                    "SELECT airline_id, airline_name FROM Airlines ORDER BY airline_name, airline_id"
                )
                return jsonify(cursor.fetchall())
        except pymysql.MySQLError:
            app.logger.error("Airline query failed")
            return jsonify(error="Could not retrieve airlines"), 503

    @app.get("/api/airline-leaderboard")
    def get_airline_leaderboard():
        origin = request.args.get("origin", "").strip().upper()
        destination = request.args.get("destination", "").strip().upper()
        if not origin or not destination:
            return jsonify(error="Origin and destination are required"), 400

        try:
            with connect_db() as connection, connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT a.airline_name, AVG(f.fare) AS avg_price,
                           MIN(f.fare) AS min_price, COUNT(*) AS total_flights
                    FROM Fare_Prices f
                    JOIN Airlines a ON a.airline_id = f.airline_id
                    WHERE f.origin_airport = %s AND f.destination_airport = %s
                    GROUP BY a.airline_id, a.airline_name
                    HAVING COUNT(*) >= 5
                    ORDER BY avg_price ASC, a.airline_id ASC
                    LIMIT 15
                    """,
                    (origin, destination),
                )
                return jsonify(cursor.fetchall())
        except pymysql.MySQLError:
            app.logger.error("Airline leaderboard query failed")
            return jsonify(error="Could not load airline leaderboard"), 503

    @app.get("/api/booking-windows")
    def get_booking_windows():
        origin = request.args.get("origin", "").strip().upper()
        destination = request.args.get("destination", "").strip().upper()
        airline_id = request.args.get("airline_id", "").strip()
        if not origin or not destination:
            return jsonify(error="Origin and destination are required"), 400
        if airline_id and not (airline_id.isascii() and airline_id.isdigit()):
            return jsonify(error="Invalid airline ID"), 400

        try:
            with connect_db() as connection, connection.cursor() as cursor:
                cursor.execute(
                    """
                    SELECT b.window_id, b.label AS booking_window,
                           b.min_days, b.max_days,
                           AVG(f.fare) AS avg_fare,
                           COUNT(*) AS total_fares
                    FROM Fare_Prices f
                    JOIN Booking_Window b
                      ON DATEDIFF(f.departure_date, f.search_date)
                         BETWEEN b.min_days AND b.max_days
                    WHERE f.origin_airport = %s
                      AND f.destination_airport = %s
                      AND f.fare IS NOT NULL
                      AND (%s IS NULL OR f.airline_id = %s)
                    GROUP BY b.window_id, b.label, b.min_days, b.max_days
                    HAVING COUNT(*) >= 5
                    ORDER BY b.min_days DESC, b.window_id
                    """,
                    (origin, destination, airline_id or None, airline_id or None),
                )
                return jsonify(cursor.fetchall())
        except pymysql.MySQLError:
            app.logger.error("Booking window query failed")
            return jsonify(error="Could not load booking-window averages"), 503

    @app.get("/api/historical-deals")
    def get_historical_deals():
        origin = request.args.get("origin", "").strip().upper()
        destination = request.args.get("destination", "").strip().upper()
        if not origin or not destination:
            return jsonify(error="Origin and destination are required"), 400

        try:
            with connect_db() as connection, connection.cursor() as cursor:
                cursor.execute(
                    """
                    WITH route_fares AS (
                        SELECT fare_id, airline_id, fare, departure_date
                        FROM Fare_Prices
                        WHERE origin_airport = %s AND destination_airport = %s
                          AND fare IS NOT NULL
                    ),
                    route_average AS (
                        SELECT AVG(fare) AS avg_price FROM route_fares
                    )
                    SELECT a.airline_name, f.fare, f.departure_date,
                           r.avg_price, r.avg_price - f.fare AS savings
                    FROM route_fares f
                    JOIN Airlines a ON a.airline_id = f.airline_id
                    CROSS JOIN route_average r
                    WHERE EXISTS (
                        SELECT 1 FROM route_fares competitor
                        WHERE competitor.airline_id <> f.airline_id
                    )
                      AND f.fare < ALL (
                          SELECT AVG(competitor.fare)
                          FROM route_fares competitor
                          WHERE competitor.airline_id <> f.airline_id
                          GROUP BY competitor.airline_id
                      )
                    ORDER BY f.fare ASC, f.fare_id ASC
                    LIMIT 15
                    """,
                    (origin, destination),
                )
                return jsonify(cursor.fetchall())
        except pymysql.MySQLError:
            app.logger.error("Historical deals query failed")
            return jsonify(error="Could not load historical deals"), 503

    @app.get("/api/flights")
    def getFlights():
        origin = request.args.get("origin", "").strip().upper()
        destination = request.args.get("destination", "").strip().upper()
        airline_id = request.args.get("airline_id", "").strip()
        stops = request.args.get("stops", "any")
        params = [origin, destination]
        if not origin or not destination: 
            return jsonify(error = "Origin and destination are required"), 400
        if airline_id and not airline_id.isdigit():
            return jsonify(error = "Not a valid airline_id"), 400
        if stops not in ("any", "nonstop", "connecting"):
            return jsonify(error="Invalid stops filter"), 400
        connection = None 
        try:
            connection = connect_db()
            where = "WHERE f.origin_airport = %s and f.destination_airport = %s"
            if airline_id:
                where += " AND f.airline_id = %s"
                params.append(airline_id)
            if stops == "nonstop":
                where += " AND f.num_stops = 0"
            elif stops == "connecting":
                where += " AND f.num_stops > 0"
            with connection.cursor() as cursor:
                cursor.execute(
                f"""
                select f.fare_id,f.origin_airport,f.destination_airport,a.airline_name,f.departure_date, f.fare,f.num_stops,f.duration_min
                from Fare_Prices f 
                Join Airlines a on a.airline_id = f.airline_id
                {where}
                order by f.fare ASC, f.fare_id ASC
                limit 20
                """, 
                params
                )
                return jsonify(cursor.fetchall())
        except pymysql.MySQLError:
            app.logger.error("Flight query failed")
            return jsonify(error="Could not retrieve flights"), 503
        finally:
            if connection is not None: 
                connection.close()
    return app


if __name__ == "__main__":
    load_dotenv(Path(__file__).parent / ".env")
    username = os.environ.get("DB_USER")
    password = os.environ.get("DB_PASSWORD")
    if not username or not password:
        raise SystemExit("Set DB_USER and DB_PASSWORD in backend/.env before starting Flask.")
    app = create_app(username, password)
    app.run(host="127.0.0.1", port=5001, debug=False)
