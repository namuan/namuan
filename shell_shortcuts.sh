# +++++ Define Aliases

alias ll='ls -lh -G'
alias git_sort_by_checkins="git for-each-ref --sort=-committerdate refs/heads/ --format='%(refname:short) %(committerdate:short) %(authorname)'"

# Aliases for projects
alias work="cd ~/workspace"
alias dircopy="pwd | tr -d '\n' | pbcopy"
alias catfile="cat << EOF > "

# Aliases for git
alias g="git"
alias gcl="git clone"
alias gs="git status"
alias gpa="git pull --all"
alias gpr="git pull --rebase"
alias gc="git commit -m"
function gcnv {
  gc "$1" --no-verify
}
alias ga="git add"
alias grc="git rebase --continue"
alias gp="git push"
alias gdi="git diff"
alias gds="git diff --staged"
alias gl="git log --graph --pretty=format:'%Cred%h%Creset -%C(yellow)%d%Creset %s %Cgreen(%cr) %C(bold blue)<%an>%Creset' --abbrev-commit --date=relative"
alias gsh="git stash"
alias gsp="git stash pop"
alias gr="git reset"
alias gpa="git pull --all"

alias urldecode='python -c "import sys, urllib as ul; print ul.unquote_plus(sys.argv[1])"'
alias urlencode='python -c "import sys, urllib as ul; print ul.quote_plus(sys.argv[1])"'

alias gcod="gco develop"
alias gcom="gco main"

alias mr="make run"
alias mt="make test"
alias mpc="make pre-commit"
alias py="./venv/bin/python3"
alias pyvenv="python3 -m venv venv"
alias svenv="source venv/bin/activate"

alias youtube_mp3="uvx yt-dlp --extract-audio --audio-format mp3"
alias youtube_mp4="uvx yt-dlp --restrict-filenames --trim-filenames 100"

alias uvr="uv run"

# mob tool
alias mstart="mob start -i -b"
alias mnext="mob next"
alias mdone="mob done"

# tmux
alias tls="tmux ls"
alias tx="tmux attach -t"

# llama
HF_HUB=$HOME/.cache/huggingface/hub

function open-llama() {
  local selected=$(find "$HF_HUB" -maxdepth 4 -name '*.gguf' ! -name 'mmproj*' | awk -F/ '{print $NF, $0}' OFS='\t' | fzf --delimiter='\t' --with-nth=1 --prompt="Model> " | cut -f2)
  [[ -z "$selected" ]] && return 1

  local name=$(basename "$selected" .gguf)
  echo "==> Starting $name..."

  llama-server -m "$selected" --port 9090 \
    -ngl 999 \
    -t 4 \
    --ctx-size 200000 \
    -b 512 \
    -ub 1024 \
    --parallel 1 \
    --flash-attn on \
    --jinja \
    --reasoning off
}

muse-glimmer() {
  llama-server \
    -hf unsloth/Muse-Glimmer-1.5-30B-GGUF:UD-Q4_K_XL \
    -hfd meta-models/Muse-Glimmer-1.5-30B-GGUF:dflash-Muse-Glimmer-1.5-30B-INT4-Q4_K.gguf \
    --offline \
    --no-mmproj \
    --spec-type draft-dflash2 \
    --spec-draft-n-max 7 \
    -ngl 99 -ngld 99 \
    -fa on \
    --jinja \
    --parallel 1 \
    --cache-reuse 256 \
    -c 131072 \
    -ctk q8_0 -ctv q8_0 \
    --temp 1.0 --top-p 0.95 --top-k 64 \
    --host 127.0.0.1 --port 9090
}

# ----- Define Aliases


# +++++ Define custom bash functions

claude_ds() {
  ANTHROPIC_BASE_URL="https://api.deepseek.com/anthropic" \
  ANTHROPIC_AUTH_TOKEN="$DEEPSEEK_API_KEY" \
  ANTHROPIC_MODEL="deepseek-v4-pro[1m]" \
  ANTHROPIC_DEFAULT_OPUS_MODEL="deepseek-v4-pro[1m]" \
  ANTHROPIC_DEFAULT_SONNET_MODEL="deepseek-v4-pro[1m]" \
  ANTHROPIC_DEFAULT_HAIKU_MODEL="deepseek-v4-flash[1m]" \
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="1" \
  CLAUDE_CODE_EFFORT_LEVEL="max" \
  claude "$@"
}

##
# Quickly starts a webserver from the current directory.
#
# Thanks to:
# http://superuser.com/questions/52483/terminal-tips-and-tricks-for-mac-os-x
#
# @param [optional, Integer] bind port number, default 8000
function serve() {
  $(which python3) -m http.server ${1:-8000}
}

function f() { find . -iname "*$1*" ;}
function fnote() { grep "$@" ~/notes.txt ;}
function h() { history | grep "$@" ;}

pi-box() {
  if [[ "$PWD" == "$HOME" ]]; then
    echo "Refusing to mount your home directory. cd into a project folder first."
    return 1
  fi

  podman run --rm -it \
    --cpus=4 \
    --memory=4g \
    --security-opt=no-new-privileges \
    --cap-drop=ALL \
    -v "$PWD:/workspace" \
    -v pi-sandbox-state:/home/node/.pi/agent \
    pi-sandbox:latest "$@"
}

function pushover() {
  curl -s \
  --form-string "token=$PUSHOVER_API_TOKEN" \
  --form-string "user=$PUSHOVER_USER_TOKEN" \
  --form-string "message=$1" \
  --form-string "title=MacTop" \
  https://api.pushover.net/1/messages.json
}

function key() {
    if [ -z "$1" ]; then
        echo "Usage: key <service_name>"
        return 1
    fi

    local service_name=$1
    local api_key

    : Use printf for the prompt to make it compatible with zsh
    printf "Enter key for %s: " "$service_name"
    read api_key

    if [ -z "$api_key" ]; then
        echo "Key cannot be empty."
        return 1
    fi

    : Add or update the key in the Keychain
    security add-generic-password -a "$USER" -s "$service_name" -w "$api_key" -U
    if [ $? -eq 0 ]; then
        echo "Key added successfully for service: $service_name"
    else
        echo "Failed to add key."
    fi
}

function getkey() {
    if [ -z "$1" ]; then
        echo "Usage: getkey <service_name>"
        return 1
    fi

    local service_name=$1
    local api_key

    api_key=$(security find-generic-password -a "$USER" -s "$service_name" -w 2>/dev/null)

    if [ $? -eq 0 ]; then
        echo "$api_key"
    else
        echo "No key found for service: $service_name"
    fi
}

function blogsearch() {
  local query="$1"

  if [ $# -eq 2 ]; then
    shift # Remove the first argument which should be `query`
  fi

  echo "Executing: search $query"
  cmd="rg \"$query\" $HOME/workspace/deskriders-web/content $HOME/workspace/namuan -H | fzf -i -e"
  eval "$cmd"
}

# PID PORT USER COMMAND
listports() {
  echo "PID        PORT                     USER        COMMAND"
  echo "--------------------------------------------------------------------------------"

  lsof -iTCP -sTCP:LISTEN -nP 2>/dev/null | tail -n +2 | while read -r line; do
    pid=$(echo "$line" | awk '{print $2}')
    port=$(echo "$line" | awk '{print $9}')
    user=$(echo "$line" | awk '{print $3}')

    # Get the FULL command line (fixes com.docke, node, java, etc.)
    cmd=$(ps -p "$pid" -o command= 2>/dev/null | sed 's/^[ \t]*//')

    # Fallback if ps fails
    [[ -z "$cmd" ]] && cmd=$(echo "$line" | awk '{print $1}')

    # Show full command - let terminal wrap if very long (no hard cutoff)
    printf "%-10s %-24s %-11s %s\n" "$pid" "$port" "$user" "$cmd"
  done
}

# One-command kill port
killport() {
  if [[ -z "$1" ]]; then
    echo "Usage: killport <port>"
    echo "Example: killport 3000"
    return 1
  fi

  local pids
  pids=$(lsof -t -iTCP:"$1" -sTCP:LISTEN 2>/dev/null)

  if [[ -z "$pids" ]]; then
    echo "✅ No listening process on port $1"
    return 0
  fi

  echo "Found process(es) on port $1 → killing PID(s): $pids"
  echo "$pids" | xargs -n1 kill -9 2>/dev/null
  echo "✅ Killed. Port $1 is now free."
}

qwen-coder() {
  local MODEL="$HOME/code-reference/AirMind/models/Qwen4-35B-A3B-UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf"

  llama-server \
    -m "$MODEL" \
    --alias qwen4-coder \
    --load-mode mmap \
    --lazy-mode on \
    -ot per_layer_token_embd=CPU \
    -ngl auto \
    -c 65536 \
    -np 1 \
    --jinja \
    --spec-type draft-mtp \
    --spec-draft-n-max 2 \
    --offline \
    --cors-origins localhost \
    --host 127.0.0.1 \
    --port 9090
}

# ----- Define custom bash functions

PROMPT=$'%{$fg[white]%} %{$fg_bold[cyan]%}%~%{$reset_color%}$(git_prompt_info) %{$fg[cyan]%}%D{[%I:%M:%S]}\
%{$fg_bold[green]%}$%{$reset_color%} '
