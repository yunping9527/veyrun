"""Read or act on the foreground Linux application via AT-SPI."""
from collections import deque
import json
import os
import subprocess
import sys
import time

def reply(data, code=0):
    print(json.dumps(data, ensure_ascii=False))
    raise SystemExit(code)

def foreground():
    window = subprocess.check_output(["xdotool", "getactivewindow"], timeout=2, text=True).strip()
    title = subprocess.check_output(["xdotool", "getwindowname", window], timeout=2, text=True).strip()
    return window, title

def interface(obj, method):
    try:
        return getattr(obj, method)()
    except (NotImplementedError, RuntimeError):
        return None

def walk(root):
    pending = deque([(root, 0)])
    visited = 0
    while pending and visited < 340:
        node, depth = pending.popleft()
        visited += 1
        if node is None:
            continue
        try:
            state = node.getState()
            if not state or state.contains(a11y.STATE_DEFUNCT):
                continue
            if depth and not state.contains(a11y.STATE_SHOWING):
                continue
            yield node, state
            if depth < 14:
                for index in range(min(node.childCount, 55)):
                    pending.append((node[index], depth + 1))
        except (RuntimeError, IndexError, AttributeError):
            continue

def app_command(a):
    global dispatched
    from gi.repository import Gio
    if a["op"] == "apps":
        query = a.get("query", "").casefold()
        apps = sorted(({"id":app.get_id(), "name":app.get_display_name()} for app in Gio.AppInfo.get_all() if app.should_show() and app.get_id()), key=lambda x: x["name"].casefold())
        reply({"apps":[app for app in apps if query in (app["name"] + " " + app["id"]).casefold()][:45]})
    app = Gio.DesktopAppInfo.new(a["app"])
    if not app or not app.should_show():
        reply({"notice":"应用不在桌面应用列表，请先用 desktop apps 查找。"},1)
    try:
        previous = foreground()
    except (OSError, subprocess.SubprocessError):
        previous = None
    # A GUI process must not inherit the SSH output pipes.
    stdout, stderr = os.dup(1), os.dup(2)
    try:
        with open(os.devnull, "wb") as null:
            os.dup2(null.fileno(), 1)
            os.dup2(null.fileno(), 2)
            dispatched = True
            launched = app.launch([], None)
    finally:
        os.dup2(stdout, 1)
        os.dup2(stderr, 2)
        os.close(stdout)
        os.close(stderr)
    if not launched:
        reply({"notice":"应用未确认启动，请先检查前台窗口。"},124)
    window = None
    for _ in range(12):
        time.sleep(.15)
        try:
            window = foreground()
            if window != previous:
                break
        except (OSError, subprocess.SubprocessError):
            continue
    reply({"launched":app.get_display_name(),"window":window[1] if window else None,
           "changed":window is not None and window != previous, "notice":"请用 desktop inspect 确认目标应用的窗口。"})


def control_name(text):
    return " ".join((text or "").split())[:170]

def tree(window_title, window_id):
    try:
        pid = int(subprocess.check_output(["xdotool", "getwindowpid", window_id], timeout=2, text=True))
    except (ValueError, OSError, subprocess.SubprocessError):
        pid = None
    matches = []
    for app in a11y.Registry.getDesktop(0):
        try:
            same_process = bool(pid and app.get_process_id() == pid)
        except (AttributeError, RuntimeError, NotImplementedError):
            same_process = False
        for root in app:
            if root and root.getRoleName() in ("frame", "dialog", "window", "alert", "file chooser"):
                state = root.getState()
                if state and state.contains(a11y.STATE_SHOWING):
                    exact = bool(window_title) and (root.name or "").strip() == window_title
                    active = state.contains(a11y.STATE_ACTIVE)
                    if exact or active and same_process:
                        matches.append((int(same_process)*4 + int(exact)*2 + int(active), root, app.name))
    if not matches:
        return None, None, []
    matches.sort(key=lambda row: row[0], reverse=True)
    if len(matches) > 1 and matches[0][0] == matches[1][0]:
        return None, None, []
    _, root, app = matches[0]
    rows = []
    for node, state in walk(root):
        role = node.getRoleName()
        if role in ("filler", "panel", "section", "redundant object", "separator", "unknown"):
            continue
        name = control_name(node.name)
        action = interface(node, "queryAction")
        editable = state.contains(a11y.STATE_EDITABLE)
        verbs = [action.getName(i) for i in range(min(action.nActions, 7))] if action else []
        data = {"role":role, "name":name}
        if verbs:
            data["actions"] = verbs
        if editable:
            data["editable"] = True
        if role != "password text" and role in ("text", "label", "paragraph", "entry"):
            txt = interface(node, "queryText")
            if txt:
                value = txt.getText(0, min(txt.characterCount, 230))
                if value and value != name:
                    data["text"] = value
        if role == "table cell" and not name:
            continue
        if name or verbs or editable or data.get("text"):
            rows.append((node, data))
    primary = {"button", "push button", "toggle button", "menu", "menu item",
               "check box", "radio button", "combo box", "file chooser"}
    rows.sort(key=lambda row: 0 if row[1].get("editable") or row[1]["role"] in primary
              else 2 if row[1]["role"] == "table cell" else 1)
    return app, root.name, rows[:48]

def locate(a, rows):
    name = control_name(a["name"])
    named = [(node, row) for node, row in rows if row["name"] == name]
    matches = [(node, row) for node, row in named if row["role"] == a["role"]]
    index = a.get("index")
    menu_roles = {"menu", "menu item"}
    if not matches and a["op"] == "click" and index is None and name and len(named) == 1:
        # A parent menu and its entries are often both called menus in a task.
        # Only recover when the exact name identifies one visible menu control.
        if a["role"] in menu_roles and named[0][1]["role"] in menu_roles:
            return named[0]
    if not matches or (index is not None and index > len(matches)):
        candidates = [{"role":row["role"], "name":row["name"]} for _, row in named[:6]]
        if candidates and not matches:
            reply({"window":a["window"], "notice":"找到同名控件，请使用回执给出的准确 role。", "candidates":candidates}, 1)
        reply({"window":a["window"], "notice":"未找到当前窗口的控件，请先重新 inspect。"}, 1)
    if index is None and len(matches) != 1:
        reply({"notice":"有多个同名控件，请指定从 1 开始的 index。"}, 1)
    return matches[(index or 1)-1]

a = json.load(sys.stdin)
dispatched = False
try:
    if a["op"] in ("apps","launch"):
        app_command(a)
    try:
        import pyatspi as a11y
    except ImportError:
        reply({"notice":"此虚拟机尚未安装 python3-pyatspi，请改用截图与键鼠。"},1)
    window_id, title = foreground()
    app, accessible_title, rows = tree(title, window_id)
    if a["op"] == "inspect":
        for _ in range(3):
            if app is not None:
                break
            time.sleep(.18)
            window_id, title = foreground()
            app, accessible_title, rows = tree(title, window_id)
    if app is None:
        reply({"window":title,"notice":"前台窗口没有可用的控件树，请改用截图与键鼠。"}, 1)
    resolved = {}
    if a["op"] != "inspect":
        if title != a["window"] or foreground() != (window_id, title):
            reply({"window":title,"notice":"前台窗口已变更，请重新 inspect。"}, 1)
        node, target = locate(a, rows)
        if target["role"] != a["role"]:
            resolved = {"resolvedControl":{"role":target["role"], "name":target["name"]}}
        if a["op"] == "fill":
            edit = interface(node, "queryEditableText")
            if not edit or not target.get("editable"):
                reply({"notice":"控件没有可编辑接口。"}, 1)
            dispatched = True
            ok = edit.setTextContents(a["text"])
        else:
            action = interface(node, "queryAction")
            verbs = target.get("actions", [])
            verb = next((v for v in ("click","press","activate","open","toggle","show menu") if v in verbs), None)
            if not action or verb is None:
                reply({"notice":"控件不支持点击，请尝试键鼠。"}, 1)
            component = interface(node, "queryComponent")
            pressed = False
            # A toolkit may hold an AT-SPI call open while a modal dialog is running.
            # For conventional buttons and menus, use the control's screen bounds.
            if component and target["role"] in ("menu", "menu item", "button", "push button", "toggle button"):
                rect = component.getExtents(a11y.DESKTOP_COORDS)
                if rect.width > 0 and rect.height > 0:
                    x, y = rect.x + rect.width // 2, rect.y + rect.height // 2
                    width, height = map(int, subprocess.check_output(
                        ["xdotool", "getdisplaygeometry"], timeout=2, text=True).split())
                    if 0 <= x < width and 0 <= y < height:
                        if foreground() != (window_id, title):
                            reply({"notice":"前台窗口已变更，请重新 inspect。"},1)
                        dispatched = True
                        ok = subprocess.run(["xdotool","mousemove",str(x),str(y),"click","1"],
                                            timeout=3, check=False).returncode == 0
                        pressed = True
            if not pressed:
                dispatched = True
                ok = action.doAction(verbs.index(verb))
        if not ok:
            reply({"notice":"控件未确认操作结果，请重新检查窗口。"}, 124)
        for _ in range(3):
            time.sleep(.18)
            try:
                window_id, title = foreground()
                app, accessible_title, rows = tree(title, window_id)
                if app is not None:
                    break
            except Exception:
                app, accessible_title, rows = None, None, []
        if app is None:
            reply({"window":title,"controls":[], **resolved,
                   "notice":"已操作控件，窗口正在切换。请重新查看窗口或核对实际结果。"})
    reply({"window":title,"application":app,"accessibleTitle":accessible_title,"controls":[row for _,row in rows], **resolved})
except Exception as error:
    if dispatched:
        reply({"notice":"操作已发出，请先查看前台窗口。", "error":type(error).__name__},124)
    reply({"notice":"桌面控件读取失败，请改用截图与键鼠。", "error":type(error).__name__},1)
