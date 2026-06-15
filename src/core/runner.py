import os
import sys
import io
import tempfile
import types
import shutil
import traceback
import compileall


def execute_workspace_code(filename, code, virtual_files):
    if not filename.endswith(".py"):
        return {
            "stdout": f"[Simulated Output for {filename}]: Successfully read static config file content.",
            "stderr": ""
        }

    temp_dir = tempfile.mkdtemp()

    run_workspace = virtual_files.copy()
    run_workspace[filename] = code

    stdout_capture = io.StringIO()
    stderr_capture = io.StringIO()

    try:
        for path, content in run_workspace.items():
            if not path:
                continue
            full_path = os.path.join(temp_dir, path)
            if path.endswith('/'):
                os.makedirs(full_path, exist_ok=True)
            else:
                os.makedirs(os.path.dirname(full_path), exist_ok=True)
                with open(full_path, "w", encoding="utf-8") as f:
                    f.write(content)

        sys.path.insert(0, temp_dir)

        sys.stdout = stdout_capture
        sys.stderr = stderr_capture

        old_argv = sys.argv
        sys.argv = [filename]

        def safe_exit(*args, **kwargs):
            raise SystemExit(*args)

        old_exit = sys.exit
        sys.exit = safe_exit

        initial_modules = set(sys.modules.keys())

        target_file_path = os.path.join(temp_dir, filename)
        local_env = {
            "__name__": "__main__",
            "__builtins__": __builtins__,
            "__file__": target_file_path
        }

        mock_main = types.ModuleType('__main__')
        for key, val in local_env.items():
            setattr(mock_main, key, val)

        old_main = sys.modules.get('__main__')
        sys.modules['__main__'] = mock_main

        try:
            with open(target_file_path, "r", encoding="utf-8") as f:
                file_content = f.read()
            compiled_code = compile(file_content, target_file_path, 'exec')
            exec(compiled_code, mock_main.__dict__, mock_main.__dict__)
        except SystemExit:
            pass
        except Exception:
            traceback.print_exc(file=stderr_capture)
        finally:
            if old_main:
                sys.modules['__main__'] = old_main
            else:
                sys.modules.pop('__main__', None)

            sys.stdout = sys.__stdout__
            sys.stderr = sys.__stderr__
            sys.argv = old_argv
            sys.exit = old_exit

            if temp_dir in sys.path:
                sys.path.remove(temp_dir)

            current_modules = list(sys.modules.keys())
            for mod_name in current_modules:
                if mod_name not in initial_modules:
                    mod = sys.modules.get(mod_name)
                    if mod and hasattr(mod, '__file__') and mod.__file__ and mod.__file__.startswith(temp_dir):
                        sys.modules.pop(mod_name, None)

    finally:
        shutil.rmtree(temp_dir, ignore_errors=True)

    return {
        "stdout": stdout_capture.getvalue(),
        "stderr": stderr_capture.getvalue()
    }