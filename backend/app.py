"""A local API that retrieves five airports from Cloud SQL."""

import os
import secrets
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
        email = payload.get("email")
        password = payload.get("password")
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

    @app.get("/api/flights")
    def getFlights():
        origin = request.args.get("origin", "").strip().upper()
        destination = request.args.get("destination", "").strip().upper()
        airline_id = request.args.get("airline_id", "").strip()
        params = [origin, destination]
        if not origin or not destination: 
            return jsonify(error = "Origin and destination are required"), 400
        if airline_id and not airline_id.isdigit():
            return jsonify(error = "Not a valid airline_id"), 400
        connection = None 
        try:
            connection = connect_db()
            where = "WHERE f.origin_airport = %s and f.destination_airport = %s"
            if airline_id:
                where += " AND f.airline_id = %s"
                params.append(airline_id)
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
