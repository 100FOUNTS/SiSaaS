"""Run a CLI with terminal stdin and stdout, forwarding its output to the check."""
import errno
import os
import signal
import subprocess
import sys

master, terminal = os.openpty()
try:
    child = subprocess.Popen(sys.argv[1:], stdin=terminal, stdout=terminal)
finally:
    os.close(terminal)

# The panel check signals this relay when it is done with the server.
signal.signal(signal.SIGTERM, lambda *_: child.terminate())
try:
    while True:
        try:
            data = os.read(master, 8192)
        except OSError as error:
            # Linux reports EIO when the child closes the PTY. macOS returns EOF.
            if error.errno != errno.EIO:
                raise
            break
        if not data:
            break
        sys.stdout.buffer.write(data)
        sys.stdout.buffer.flush()
except BaseException:
    if child.poll() is None:
        child.terminate()
    raise
finally:
    os.close(master)
    status = child.wait()
sys.exit(status)
