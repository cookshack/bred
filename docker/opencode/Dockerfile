FROM node:24

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl clangd cppcheck git file iputils-ping man-db groff-base procps python3-pip ripgrep shellcheck strace traceroute chromium fonts-liberation texlive-latex-base texlive-latex-recommended && rm -rf /var/lib/apt/lists/*

# gersemi is gvmd's CMake formatter.  clang-format is pinned to the version
# gvm-libs' CI checks with (ubuntu-26.04 ships 21.1.6); Debian's is 14 and
# disagrees, so let the wheel's binary in /usr/local/bin be the one on PATH.
RUN pip3 install --break-system-packages --no-cache-dir clang-format==21.1.6 gersemi

RUN curl -fsSL https://opencode.ai/v2/install | bash -s -- --version 2.4.4 --no-modify-path \
 && mv /root/.opencode/bin/opencode /usr/local/bin/opencode \
 && chmod 755 /usr/local/bin/opencode

# Rename the base image's node user (uid 1000) to matt and give it the same home
# as the host user. Bind mounts already arrive as uid 1000, so ownership is
# unchanged; the point is that ~/src/... resolves the same inside and out.
# /home/node is kept as a symlink so older scripts that hardcode it still work.
RUN groupmod -n matt node \
 && usermod -l matt -d /home/matt -m node \
 && rm -rf /home/node \
 && ln -s /home/matt /home/node

# Headless render helper: system Chromium + puppeteer-core (see tools/render.mjs)
COPY tools /home/matt/tools
RUN npm install --prefix /home/matt/tools --omit=dev

# Named commands for the scripts an agent is expected to run, so it never has to
# find a path first (a repo's bin/ is not on PATH)
COPY bin /usr/local/bin

# Global skill so agents discover the render helper in every session
COPY skills /home/matt/.config/opencode/skills

# Global agent definitions: an agent belongs to the image, not to whichever
# checkout a chat happens to open.  A project-local .opencode/agent only
# resolves when the chat's project is that checkout, so the rigs' agents
# (sweeper, fixer) would otherwise need copying into every clone.
COPY agent /home/matt/.config/opencode/agent

# Global rules so every session knows the agent cannot push
COPY global-AGENTS.md /home/matt/.config/opencode/AGENTS.md

# Global plugins: no background shell commands (keeps blocking calls visible),
# no session relocation (worktrees are worked in by absolute path)
COPY plugin /home/matt/.config/opencode/plugin

RUN mkdir -p /home/matt/.local/share/opencode && chown -R matt:matt /home/matt/.local /home/matt/tools /home/matt/.config
ENV HOME=/home/matt
USER matt
RUN git config --global core.excludesFile /home/matt/.gitignore
WORKDIR /home/matt

ENTRYPOINT ["opencode"]
