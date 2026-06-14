from flask import Flask
from routes.editor_routes import editor_bp

app = Flask(__name__, template_folder="templates")
app.register_blueprint(editor_bp)

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=True)