"""One root guest PTY per operator attachment, with framed input and resize."""
import fcntl
import json
import os
import pty
import selectors
import signal
import struct
import sys
import termios

child, master = pty.fork()
if child == 0:
    os.environ.update(HOME='/root', TERM='xterm-256color', LANG='C.UTF-8')
    os.execv('/bin/bash', ['bash', '--login', '-i'])

selector = selectors.DefaultSelector()
selector.register(0, selectors.EVENT_READ)
selector.register(master, selectors.EVENT_READ)
pending = b''
try:
    while True:
        for key, _ in selector.select():
            if key.fd == master:
                try:
                    data = os.read(master, 16384)
                except OSError:
                    sys.exit(0)
                if not data:
                    sys.exit(0)
                sys.stdout.buffer.write(data)
                sys.stdout.buffer.flush()
            else:
                data = os.read(0, 16384)
                if not data:
                    sys.exit(0)
                pending += data
                while b'\n' in pending:
                    line, pending = pending.split(b'\n', 1)
                    message = json.loads(line)
                    if message['type'] == 'resize':
                        fcntl.ioctl(master, termios.TIOCSWINSZ,
                                    struct.pack('HHHH', message['rows'], message['cols'], 0, 0))
                    else:
                        raw = message['data'].encode('utf-8')
                        while raw:
                            raw = raw[os.write(master, raw):]
finally:
    selector.close()
    os.close(master)
    try:
        os.killpg(child, signal.SIGHUP)
    except ProcessLookupError:
        pass
    os.waitpid(child, 0)
