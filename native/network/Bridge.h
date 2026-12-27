#include <stdlib.h>
#include <launch.h>
#include <libproc.h>
#include <sys/un.h>

static inline int controlSocket(void) {
    int *fds = NULL;
    size_t count = 0;
    if (launch_activate_socket("Control", &fds, &count) != 0 || count != 1) return -1;
    int fd = fds[0];
    free(fds);
    return fd;
}
