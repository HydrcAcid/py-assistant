from flask import Blueprint, render_template, request, jsonify, send_file
import zipfile
import io
from google import genai
from google.genai import types
from core.workspace import VIRTUAL_FILES
from core.runner import execute_workspace_code

editor_bp = Blueprint('editor', __name__)
client = genai.Client()
gemini_model = 'gemini-3-flash-preview'

@editor_bp.route("/")
def index():
    return render_template("index.html", virtual_files=VIRTUAL_FILES)


@editor_bp.route("/save", methods=["POST"])
def save_file():
    data = request.json
    filename = data.get("filename")
    code = data.get("code", "")
    if not filename:
        return jsonify({"success": False, "error": "No filename provided"}), 400

    VIRTUAL_FILES[filename] = code
    return jsonify({"success": True})


@editor_bp.route("/delete-file", methods=["POST"])
def delete_file():
    data = request.json
    filename = data.get("filename")
    if filename in VIRTUAL_FILES and filename != "main.py":
        del VIRTUAL_FILES[filename]
        return jsonify({"success": True})
    return jsonify({"success": False, "error": "Cannot delete default/main files"}), 400


@editor_bp.route("/delete-folder", methods=["POST"])
def delete_folder():
    data = request.json
    folder_path = data.get("folder_path", "")
    if not folder_path:
        return jsonify({"success": False, "error": "No folder path provided"}), 400

    prefix = folder_path if folder_path.endswith('/') else folder_path + '/'
    keys_to_delete = [k for k in VIRTUAL_FILES.keys() if k.startswith(prefix) or k == folder_path]
    keys_to_delete = [k for k in keys_to_delete if k != "main.py"]

    for k in keys_to_delete:
        if k in VIRTUAL_FILES:
            del VIRTUAL_FILES[k]

    return jsonify({"success": True, "deleted_count": len(keys_to_delete)})


@editor_bp.route("/import-workspace", methods=["POST"])
def import_workspace():
    data = request.json
    imported_files = data.get("files", {})

    VIRTUAL_FILES.clear()
    for path, contents in imported_files.items():
        VIRTUAL_FILES[path] = contents

    if not VIRTUAL_FILES:
        VIRTUAL_FILES["main.py"] = "# Welcome to your new workspace!\nprint('Hello World!')\n"

    return jsonify({"success": True, "files": VIRTUAL_FILES})


@editor_bp.route("/download-workspace", methods=["GET"])
def download_workspace():
    if not VIRTUAL_FILES:
        return jsonify({"success": False, "error": "Workspace is empty"}), 400

    # Create an in-memory byte buffer to hold the zip file
    memory_file = io.BytesIO()

    with zipfile.ZipFile(memory_file, 'w', zipfile.ZIP_DEFLATED) as zip_archive:
        for filename, file_content in VIRTUAL_FILES.items():
            # Skip empty entries or folder keys if they don't contain file data
            if not filename or filename.endswith('/'):
                continue
            # Write file data into the archive wrapper
            zip_archive.writestr(filename, file_content)

    # Reset the stream buffer pointer to the beginning before reading
    memory_file.seek(0)

    return send_file(
        memory_file,
        mimetype="application/zip",
        as_attachment=True,
        download_name="pylite_project.zip"
    )


@editor_bp.route("/move-item", methods=["POST"])
def move_item():
    data = request.json
    source = data.get("source")
    target_folder = data.get("target_folder", "")
    is_folder = data.get("is_folder", False)

    if not source:
        return jsonify({"success": False, "error": "No source path provided"}), 400

    target_folder_clean = target_folder[:-1] if target_folder.endswith('/') else target_folder

    if is_folder:
        source_folder_clean = source[:-1] if source.endswith('/') else source
        folder_name = source_folder_clean.split('/')[-1]

        new_folder_prefix = f"{target_folder_clean}/{folder_name}" if target_folder_clean else folder_name

        if new_folder_prefix == source_folder_clean:
            return jsonify({"success": True, "message": "No change"})

        if source_folder_clean == target_folder_clean or target_folder_clean.startswith(source_folder_clean + "/"):
            return jsonify({"success": False, "error": "Cannot move a folder inside itself"}), 400

        prefix_old = source_folder_clean + "/"
        prefix_new = new_folder_prefix + "/"

        updates = {}
        keys_to_delete = []
        for k, v in list(VIRTUAL_FILES.items()):
            if k == source_folder_clean or k == source_folder_clean + "/":
                keys_to_delete.append(k)
                updates[prefix_new] = v
            elif k.startswith(prefix_old):
                keys_to_delete.append(k)
                new_key = k.replace(prefix_old, prefix_new, 1)
                updates[new_key] = v

        for k in keys_to_delete:
            VIRTUAL_FILES.pop(k, None)

        VIRTUAL_FILES.update(updates)
        return jsonify({"success": True, "new_paths": list(updates.keys())})

    else:
        if source not in VIRTUAL_FILES:
            return jsonify({"success": False, "error": "Source file does not exist"}), 400

        filename = source.split("/")[-1]
        new_path = f"{target_folder_clean}/{filename}" if target_folder_clean else filename

        if new_path == source:
            return jsonify({"success": True, "message": "No change"})

        if new_path in VIRTUAL_FILES:
            return jsonify({"success": False, "error": f"A file named '{filename}' already exists."}), 400

        VIRTUAL_FILES[new_path] = VIRTUAL_FILES.pop(source)
        return jsonify({"success": True, "new_path": new_path})

@editor_bp.route("/rename-file", methods=["POST"])
def rename_file():
    data = request.json
    old_filename = data.get("old_filename")
    new_filename = data.get("new_filename")

    if not old_filename or not new_filename:
        return jsonify({"success": False, "error": "Missing file paths"}), 400

    if old_filename == "main.py":
        return jsonify({"success": False, "error": "Cannot rename root entry file main.py"}), 400

    if old_filename not in VIRTUAL_FILES:
        return jsonify({"success": False, "error": "Source file does not exist"}), 400

    if new_filename in VIRTUAL_FILES:
        return jsonify({"success": False, "error": f"A file named '{new_filename}' already exists."}), 400

    # Pop the old key and assign its contents to the new key name
    VIRTUAL_FILES[new_filename] = VIRTUAL_FILES.pop(old_filename)
    return jsonify({"success": True})

@editor_bp.route("/run", methods=["POST"])
def run_code():
    data = request.json
    code = data.get("code", "")
    filename = data.get("filename", "main.py")

    result = execute_workspace_code(filename, code, VIRTUAL_FILES)
    return jsonify(result)


@editor_bp.route("/chat", methods=["POST"])
def chat_assistant():
    data = request.json
    user_message = data.get("message")
    active_file = data.get("active_file")
    file_content = data.get("file_content", "")

    if not user_message:
        return jsonify({"success": False, "error": "Message is empty"}), 400

    system_instruction = (
        "You are an expert programming assistant built into an IDE. You have access to the user's currently open file.\n"
        "You can answer questions, explain code, find bugs, or directly rewrite/modify the file if requested.\n\n"
        "If the user explicitly asks you to write tests for a specific test file destination path, fulfill "
        "the query by returning the complete testing codebase suite inside the 'updated_code' JSON parameter.\n\n"
        "If not specified otherwise, files passed to you will be python files.\n"
        "Pay close attention to good programming practices and follow SOLID rules.\n"
        "When editing code, use comments as sparingly as possible.\n"
        "CRITICAL: You must respond ONLY in a valid JSON object matching this schema:\n"
        "{\n"
        '  "reply": "Your conversational markdown response explanation here.",\n'
        '  "updated_code": "The complete rewritten file content strings here IF you modified or generated new code. Otherwise, null."\n'
        "}\n"
        "Do not wrap your output in ```json blocks. Return raw JSON text directly."
    )

    prompt = f"""
Current Active File: {active_file}
--- Current File Content Begin ---
{file_content}
--- Current File Content End ---

User Query: {user_message}
"""

    try:
        response = client.models.generate_content(
            model=gemini_model,
            contents=prompt,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                response_mime_type="application/json",
                temperature=0.2
            )
        )

        import json
        ai_data = json.loads(response.text)

        # CHANGE: Do NOT overwrite VIRTUAL_FILES[active_file] here yet.
        # Just tell the frontend that updated code is available to review.
        if ai_data.get("updated_code") is not None and active_file:
            ai_data["code_updated_successfully"] = True
        else:
            ai_data["code_updated_successfully"] = False

        return jsonify({"success": True, "data": ai_data})

    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 500