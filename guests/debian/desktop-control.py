#!/usr/bin/python3
"""Operations on the logged-in Xfce session, independent of any application."""
import json
import os
import re
import signal
import subprocess
import sys
import time

os.environ['DISPLAY'] = ':0'
os.environ['XAUTHORITY'] = '/home/robot/.Xauthority'


def x(*args):
    p = subprocess.run(['xdotool', *map(str, args)], capture_output=True, text=True, timeout=15)
    if p.returncode or 'No such key name' in p.stderr:
        raise RuntimeError(p.stderr.strip() or 'desktop input failed')
    return p.stdout.strip()


def state():
    width, height = map(int, x('getdisplaygeometry').split())
    try:
        window = x('getactivewindow')
    except RuntimeError:
        window = '0'
    return dict(width=width, height=height, window=window)


def stale():
    print('桌面窗口或分辨率发生变化，请重新截图。', file=sys.stderr)
    sys.exit(75)


def focused_window_class(window):
    if window == '0':
        return ''
    return subprocess.run(['xprop', '-id', window, 'WM_CLASS'], capture_output=True,
                          text=True, timeout=3).stdout.lower()


def point(a, current, *names):
    values = [a[n] for n in names]
    if any(type(v) is not int or not 0 <= v < current['width' if n.lower().endswith('x') else 'height']
           for n, v in zip(names, values)):
        raise ValueError('坐标超出桌面范围')
    return values


def number(value, minimum, maximum):
    if type(value) is not int or not minimum <= value <= maximum:
        raise ValueError('输入参数超出范围')
    return value


def act(a):
    current = state()
    expected = a.get('observed')
    if expected and any(expected.get(k) != current[k] for k in current if k in expected):
        stale()
    op = a['action']
    if op in ('move', 'click'):
        px, py = point(a, current, 'x', 'y')
        if op == 'move':
            x('mousemove', px, py)
        else:
            button = number(a.get('button', 1), 1, 3)
            count = number(a.get('count', 1), 1, 3)
            x('mousemove', px, py, 'click', '--repeat', count, '--delay', 80, button)
    elif op == 'drag':
        sx, sy, tx, ty = point(a, current, 'fromX', 'fromY', 'toX', 'toY')
        button = number(a.get('button', 1), 1, 3)
        try:
            x('mousemove', sx, sy, 'mousedown', button, 'sleep', .15, 'mousemove', tx, ty, 'sleep', .15)
        finally:
            x('mouseup', button)
    elif op == 'scroll':
        x('click', '--repeat', number(a['ticks'], 1, 20), '--delay', 55,
          {'up': 4, 'down': 5, 'left': 6, 'right': 7}[a['direction']])
    elif op == 'keys':
        keys = a['keys']
        if not re.fullmatch(r'[A-Za-z0-9_]+(?:\+[A-Za-z0-9_]+)*(?: [A-Za-z0-9_]+(?:\+[A-Za-z0-9_]+)*)*', keys):
            raise ValueError('无效快捷键')
        x('key', '--clearmodifiers', *keys.split())
    elif op == 'type':
        text = a['text']
        if not text:
            return
        if '\0' in text or len(text) > 12000:
            raise ValueError('无效文本')
        if len(text) <= 1500 and re.fullmatch(r'[ -~]+', text):
            x('type', '--clearmodifiers', '--delay', 1, '--', text)
        else:
            cls = focused_window_class(current['window'])
            paste = 'ctrl+shift+v' if re.search('terminal|terminator|konsole|kitty|alacritty|wezterm', cls) else 'ctrl+v'
            subprocess.run(['xclip', '-selection', 'clipboard', '-i'], input=text.encode(),
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True, timeout=3)
            time.sleep(.15)
            if state() != current:
                stale()
            x('key', '--clearmodifiers', paste)
    elif op == 'open_url':
        url = a['url']
        if not re.search('chromium|google-chrome|firefox|brave|vivaldi|microsoft-edge', focused_window_class(current['window'])):
            raise RuntimeError('前台不是浏览器，请先切换到浏览器。')
        x('key', '--clearmodifiers', 'ctrl+l')
        time.sleep(.15)
        if state() != current:
            stale()
        x('type', '--clearmodifiers', '--delay', 1, '--', url)
        if state() != current:
            stale()
        x('key', '--clearmodifiers', 'Return')
    else:
        raise ValueError('未知桌面操作')


def interrupted(_signum, _frame):
    raise InterruptedError('桌面操作已中断')


if __name__ == '__main__':
    for sig in (signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, interrupted)
    try:
        if sys.argv[1:] == ['status']:
            print(json.dumps(state()))
        elif sys.argv[1:] == ['input']:
            act(json.load(sys.stdin))
        else:
            raise ValueError('用法：veyrun-desktop status|input')
    except Exception as e:
        print(str(e), file=sys.stderr)
        sys.exit(1)
