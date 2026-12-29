/* GlassChat shared sidebar and rail.
   Loaded before app.js so the socket and shared UI helpers exist
   before the main chat client initializes. */

if (typeof $ === 'undefined') {
  window.$ = id => document.getElementById(id);
}
if (typeof escapeHtml === 'undefined') {
  window.escapeHtml = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}
if (typeof socket === 'undefined') {
  window.socket = io();
}
function sbMyName() {
  return (typeof myName !== 'undefined' && myName) || '';
}

/* Keep secondary screens inside the sidebar's contextual surface.
   The chat remains mounted while profiles, friends, room controls and
   deleted messages are browsed, avoiding stacked full-screen windows. */
function ensureRailFlyoutSection(name, flyoutId) {
  const rail = $('side-rail');
  let section = document.querySelector('.rail-section[data-section="' + name + '"]');
  if (!section) {
    section = document.createElement('div');
    section.className = 'rail-section rail-programmatic-section';
    section.dataset.section = name;
    rail.appendChild(section);
  }
  let flyout = $(flyoutId);
  if (!flyout) {
    flyout = document.createElement('div');
    flyout.id = flyoutId;
    flyout.className = 'rail-flyout';
    section.appendChild(flyout);
  }
  return { section, flyout };
}
function mountSidebarViews() {
  const friendsSection = document.querySelector('.rail-section[data-section="friends"]');
  const friendsView = $('friends-view');
  if (friendsSection && friendsView) {
    friendsView.classList.remove('hidden');
    friendsView.classList.add('rail-flyout', 'rail-sidebar-view');
    friendsSection.appendChild(friendsView);
  }
  const profile = $('profile-view');
  if (profile) {
    const { flyout } = ensureRailFlyoutSection('profilepage', 'profile-page-flyout');
    profile.classList.remove('hidden');
    profile.classList.add('rail-sidebar-view');
    flyout.appendChild(profile);
  }
  const { flyout: settingsFlyout } = ensureRailFlyoutSection('roomsettings', 'room-settings-flyout');
  settingsFlyout.setAttribute('aria-label', 'Room settings');
  const deletedScreen = $('recently-deleted-screen');
  const deletedCard = deletedScreen?.querySelector('.rd-card');
  if (deletedCard) {
    const { flyout } = ensureRailFlyoutSection('recentlydeleted', 'recently-deleted-flyout');
    deletedCard.classList.remove('chat-card');
    deletedCard.classList.add('rail-sidebar-view');
    flyout.appendChild(deletedCard);
  }
}
mountSidebarViews();

/* Searchable emoji set for room icons — not exhaustive, but covers
   the common categories people actually reach for. */
const EMOJI_LIST = [["😀","grinning happy smile"],["😂","laugh joy tears funny"],["😅","sweat laugh relief"],["😊","smile blush happy"],["😍","love heart eyes crush"],["🥰","love hearts adore"],["😘","kiss love"],["😜","wink silly tongue"],["🤔","think hmm thinking"],["😎","cool sunglasses"],["🥳","party celebrate birthday"],["😭","cry sad tears"],["😡","angry mad rage"],["😱","scream shock scared"],["🥺","pleading puppy eyes sad"],["🤯","mind blown shocked"],["😴","sleep tired zzz"],["🤢","sick nauseous gross"],["🤩","star struck excited"],["😇","angel innocent halo"],["🙃","upside down silly"],["😏","smirk sly"],["🤗","hug embrace"],["🤫","shh quiet secret"],["👍","thumbs up good yes"],["👎","thumbs down bad no"],["👏","clap applause"],["🙌","hands up celebrate"],["🙏","pray please thanks"],["💪","muscle strong flex"],["👋","wave hello hi bye"],["✌️","peace victory"],["🤝","handshake deal agree"],["👀","eyes look watch"],["🧠","brain smart think"],["💀","skull dead"],["👻","ghost spooky"],["🤖","robot bot ai"],["👽","alien ufo"],["🐱","cat kitty"],["🐶","dog puppy"],["🦊","fox"],["🐻","bear"],["🐼","panda"],["🐨","koala"],["🦁","lion"],["🐯","tiger"],["🐸","frog"],["🐵","monkey"],["🦄","unicorn"],["🐔","chicken"],["🐧","penguin"],["🦉","owl"],["🐢","turtle"],["🐍","snake"],["🐙","octopus"],["🐬","dolphin"],["🐳","whale"],["🦋","butterfly"],["🐝","bee"],["🌸","flower blossom spring"],["🌻","sunflower"],["🌹","rose flower"],["🌵","cactus"],["🌲","tree pine forest"],["🍀","clover luck"],["🌈","rainbow pride"],["☀️","sun sunny"],["🌙","moon night"],["⭐","star"],["✨","sparkle magic"],["🔥","fire hot lit"],["💧","water drop"],["❄️","snow cold winter"],["⚡","lightning bolt zap"],["🌊","wave ocean sea"],["🍕","pizza food"],["🍔","burger food"],["🌮","taco food"],["🍟","fries food"],["🍩","donut sweet"],["🍰","cake dessert"],["🍦","ice cream"],["🍿","popcorn movie"],["☕","coffee drink"],["🍺","beer drink"],["🍷","wine drink"],["🧋","boba tea drink"],["🍎","apple fruit"],["🍌","banana fruit"],["🍇","grapes fruit"],["🍓","strawberry fruit"],["⚽","soccer football sport"],["🏀","basketball sport"],["🏈","football sport"],["⚾","baseball sport"],["🎾","tennis sport"],["🏐","volleyball sport"],["🎮","game controller gaming"],["🕹️","joystick arcade gaming"],["🎲","dice game board"],["♟️","chess game strategy"],["🎯","dart target goal"],["🎳","bowling game"],["🎸","guitar music"],["🎧","headphones music"],["🎤","mic karaoke music"],["🎬","movie film clapper"],["📚","books study read"],["✏️","pencil write"],["📝","note write memo"],["💡","idea lightbulb"],["🔬","science lab microscope"],["🧪","test tube science chemistry"],["🖥️","computer desktop tech"],["💻","laptop computer tech"],["📱","phone mobile"],["⌚","watch time clock"],["🔒","lock secure private"],["🔑","key unlock"],["💰","money cash rich"],["💎","gem diamond jewel"],["🏆","trophy win champion"],["🎁","gift present"],["🎉","party celebrate confetti"],["🎈","balloon party"],["🚀","rocket launch space"],["🛸","ufo alien spaceship"],["🌍","earth world globe"],["🗺️","map travel"],["✈️","plane travel flight"],["🚗","car drive"],["🏠","house home"],["🏰","castle fantasy"],["⛺","tent camp"],["🏖️","beach vacation"],["💬","chat speech bubble talk"],["🫧","bubble bubbles"],["❤️","heart love red"],["💙","heart love blue"],["💚","heart love green"],["💛","heart love yellow"],["💜","heart love purple"],["🖤","heart love black"],["🤍","heart love white"],["🧡","heart love orange"],["💯","hundred perfect"],["✅","check yes done"],["❌","cross no wrong"],["❓","question mark"],["❗","exclamation mark"],["⚠️","warning caution"]];

/* ── state ── */
let currentRoomId = 'general';
let currentRoomInfo = { id: 'general', name: 'General', icon: '💬', isDefault: true, isAdmin: false, isCoAdmin: false, isPrivileged: false, members: [], bans: [] };
let myRooms = [];
let notificationsList = [];
let unreadMap = {}; // roomId -> unread count, kept in sync via the 'unread-update' socket event

/* ── recent-rooms tracking (client-side, per browser) ── */
function touchRoomRecency(roomId) {
  try {
    const map = JSON.parse(localStorage.getItem('gc_room_recency') || '{}');
    map[roomId] = Date.now();
    localStorage.setItem('gc_room_recency', JSON.stringify(map));
  } catch {}
}
function getRoomRecency(roomId) {
  try { return JSON.parse(localStorage.getItem('gc_room_recency') || '{}')[roomId] || 0; }
  catch { return 0; }
}

function timeAgoShort(ts) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s/60)}m`;
  if (s < 86400) return `${Math.floor(s/3600)}h`;
  return `${Math.floor(s/86400)}d`;
}

/* General always shows the same outline chat-bubble SVG used elsewhere
   in the sidebar (matching CHAT_ICON_SVG, defined in app.js) instead of
   an emoji, since it's the app's home room rather than a custom one. */
function setRoomIconEl(el, room) {
  if (room && room.id === 'general' && typeof CHAT_ICON_SVG === 'string') {
    el.innerHTML = CHAT_ICON_SVG;
  } else {
    el.textContent = (room && room.icon) || '💬';
  }
}

function updateCurrentRoomLabel() {
  const iconEl = $('current-room-icon'), nameEl = $('current-room-name'), labelEl = $('current-room-label');
  if (!labelEl) return; // no chat header currently mounted (shouldn't happen now that games is a view, not a page)
  setRoomIconEl(iconEl, currentRoomInfo);
  nameEl.textContent = currentRoomInfo.name || 'General';
  labelEl.title = currentRoomInfo.isPrivileged ? `${currentRoomInfo.name} — room settings` : currentRoomInfo.name;
  labelEl.classList.toggle('is-privileged', !!currentRoomInfo.isPrivileged);
}

/* ── rooms list (top 5 most recently used) ── */
function topRecentRooms(n = 5) {
  return [...myRooms].sort((a, b) => getRoomRecency(b.id) - getRoomRecency(a.id)).slice(0, n);
}
let myRoomQuery = '';
if ($('my-room-filter')) $('my-room-filter').addEventListener('input', e => { myRoomQuery = e.target.value.trim().toLowerCase(); renderRoomList(); });
function renderRoomList() {
  renderQuickRooms();
  const list = $('room-list');
  list.innerHTML = '';
  if (!myRooms.length) {
    list.innerHTML = '<div class="room-list-empty">No rooms yet</div>';
    return;
  }
  const sorted = [...myRooms]
    .sort((a,b) => (a.id === 'general' ? -1 : b.id === 'general' ? 1 : getRoomRecency(b.id)-getRoomRecency(a.id)))
    .filter(room => !myRoomQuery || room.name.toLowerCase().includes(myRoomQuery));
  if (!sorted.length) {
    list.innerHTML = '<div class="room-list-empty">No rooms match that search</div>';
    return;
  }
  sorted.forEach(room => {
    const row = document.createElement('div');
    row.className = 'room-row' + (room.id === currentRoomId ? ' active' : '');
    row.dataset.roomId = room.id;
    const icon = document.createElement('span');
    icon.className = 'room-row-icon';
    setRoomIconEl(icon, room);
    row.appendChild(icon);
    const name = document.createElement('span');
    name.className = 'room-row-name';
    name.textContent = room.name;
    row.appendChild(name);
    if (room.isAdmin || room.isCoAdmin) {
      const badge = document.createElement('span');
      badge.className = 'room-row-admin-badge';
      badge.textContent = room.isAdmin ? 'ADMIN' : 'CO-ADMIN';
      row.appendChild(badge);
    }
    const unread = unreadMap[room.id] || 0;
    if (unread > 0 && room.id !== currentRoomId) {
      const dot = document.createElement('span');
      dot.className = 'room-row-unread-badge';
      dot.textContent = unread > 9 ? '9+' : String(unread);
      row.appendChild(dot);
    }
    row.addEventListener('click', () => switchToRoom(room.id));
    row.addEventListener('contextmenu', e => {
      if (room.id === 'general') return;
      e.preventDefault();
      if (room.id !== currentRoomId) {
        socket.emit('switch-room',{roomId:room.id});
        currentRoomId=room.id;
        currentRoomInfo=room;
        touchRoomRecency(room.id);
        updateCurrentRoomLabel();
        renderRoomList();
        collapseRailSections();
        if(typeof showChatView==='function')showChatView();
      }
      if (typeof openRoomSettings === 'function') openRoomSettings(row);
    });
    list.appendChild(row);
  });
}

/* Quick-access room icons, always visible in the rail's empty space
   (no flyout needed) so you can hop straight into any of your 5 most
   recent rooms from wherever you are — including mid-game, since
   switchToRoom() below always jumps back to the chat view too. */
function renderQuickRooms() {
  const box = $('rail-quick-rooms');
  if (!box) return;
  box.innerHTML = '';
  topRecentRooms(5).forEach(room => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'rail-quick-room' + (room.id === currentRoomId ? ' active' : '');
    row.title = room.name;

    const icon = document.createElement('span');
    icon.className = 'rail-icon-btn';
    setRoomIconEl(icon, room);
    row.appendChild(icon);

    const name = document.createElement('span');
    name.className = 'rail-label';
    name.textContent = room.name;
    row.appendChild(name);

    const unread = unreadMap[room.id] || 0;
    if (unread > 0 && room.id !== currentRoomId) {
      const dot = document.createElement('span');
      dot.className = 'room-row-unread-badge rail-quick-room-badge';
      dot.textContent = unread > 9 ? '9+' : String(unread);
      row.appendChild(dot);
    }

    row.addEventListener('click', () => switchToRoom(room.id));
    box.appendChild(row);
  });
}

/* ── searchable emoji picker (room icons) ── */
function openIconPicker(roomId, anchorEl) {
  document.querySelectorAll('.icon-picker').forEach(p => p.remove());
  const picker = document.createElement('div');
  picker.className = 'icon-picker';

  const search = document.createElement('input');
  search.className = 'icon-picker-search';
  search.placeholder = 'Search emoji...';
  search.autocomplete = 'off';
  picker.appendChild(search);

  const grid = document.createElement('div');
  grid.className = 'icon-picker-grid';
  picker.appendChild(grid);

  function renderGrid(list) {
    grid.innerHTML = '';
    list.slice(0, 150).forEach(([emoji]) => {
      const b = document.createElement('button');
      b.textContent = emoji; b.title = emoji;
      b.addEventListener('click', () => { socket.emit('set-room-icon', { roomId, icon: emoji }); picker.remove(); });
      grid.appendChild(b);
    });
    if (!list.length) grid.innerHTML = '<div class="icon-picker-empty">No matches</div>';
  }
  renderGrid(EMOJI_LIST);
  search.addEventListener('input', () => {
    const q = search.value.trim().toLowerCase();
    renderGrid(!q ? EMOJI_LIST : EMOJI_LIST.filter(([, kw]) => kw.includes(q)));
  });

  document.body.appendChild(picker);
  search.focus();
  const r = anchorEl.getBoundingClientRect();
  picker.style.top = Math.min(r.bottom + 6, window.innerHeight - 260) + 'px';
  picker.style.left = Math.min(r.left, window.innerWidth - 220) + 'px';
  const close = ev => { if (!picker.contains(ev.target) && ev.target !== anchorEl) { picker.remove(); document.removeEventListener('click', close); } };
  setTimeout(() => document.addEventListener('click', close), 0);
}

/* ── room settings (admin/co-admin): icon, promote, kick, ban ──
   A light anchored panel (matching the emoji picker's style) rather
   than a heavy full-screen dark modal. */
const BAN_DURATIONS = [['1h','1 hour'],['1d','1 day'],['1w','1 week'],['30d','30 days']];
function openRoomSettings(anchorEl) {
  if (!currentRoomInfo || currentRoomId === 'general') return;
  const settingsHost = $('room-settings-flyout');
  if (!settingsHost) return;
  settingsHost.replaceChildren();

  const panel = document.createElement('div');
  panel.className = 'room-settings-panel';

  const header = document.createElement('div');
  header.className = 'rs-header';
  const iconBtn = document.createElement('button');
  iconBtn.className = 'rs-icon-btn';
  iconBtn.textContent = currentRoomInfo.icon || '💬';
  iconBtn.title = 'Change room icon';
  iconBtn.hidden = !currentRoomInfo.isPrivileged;
  iconBtn.addEventListener('click', e => { e.stopPropagation(); openIconPicker(currentRoomId, iconBtn); });
  const title = document.createElement('div');
  title.className = 'rs-title';
  title.textContent = `${currentRoomInfo.name} settings`;
  const closeBtn = document.createElement('button');
  closeBtn.className = 'rs-close';
  closeBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  closeBtn.addEventListener('click', () => { settingsHost.replaceChildren(); collapseRailSections(); });
  header.appendChild(iconBtn); header.appendChild(title); header.appendChild(closeBtn);
  panel.appendChild(header);
  if (currentRoomInfo.isAdmin) {
    const renameRow = document.createElement('div');
    renameRow.className = 'rs-rename-row';
    const renameInput = document.createElement('input');
    renameInput.className = 'rs-invite-input';
    renameInput.value = currentRoomInfo.name;
    renameInput.maxLength = 30;
    renameInput.setAttribute('aria-label','Room name');
    const renameBtn = document.createElement('button');
    renameBtn.className = 'rs-action-btn rs-promote';
    renameBtn.textContent = 'Rename';
    const submitRename = () => {
      const next = renameInput.value.trim();
      if (next.length < 2) { showToast('Room names need at least 2 characters'); return; }
      if (next === currentRoomInfo.name) return;
      socket.emit('rename-room',{roomId:currentRoomId,name:next});
    };
    renameBtn.addEventListener('click',submitRename);
    renameInput.addEventListener('keydown',e=>{if(e.key==='Enter')submitRename();});
    renameRow.appendChild(renameInput);renameRow.appendChild(renameBtn);
    panel.appendChild(renameRow);
  }

  const inviteRow = document.createElement('div');
  inviteRow.className = 'rs-invite-row';
  const inviteInput = document.createElement('input');
  inviteInput.className = 'rs-invite-input';
  inviteInput.placeholder = 'Search people to invite...';
  inviteInput.autocomplete = 'off';
  const inviteBtn = document.createElement('button');
  inviteBtn.className = 'rs-action-btn rs-promote'; inviteBtn.textContent = 'Invite';
  inviteBtn.disabled = true;
  const inviteCoBtn = document.createElement('button');
  inviteCoBtn.className = 'rs-action-btn rs-promote'; inviteCoBtn.textContent = '+Co';
  inviteCoBtn.title = 'Invite as co-admin';
  inviteCoBtn.disabled = true;
  function doInvite(asCoAdmin) {
    const profileId = inviteInput.dataset.profileId || '';
    if (!profileId) { showToast('Choose someone from the search results first'); inviteInput.focus(); return; }
    inviteBtn.disabled = true; inviteCoBtn.disabled = true;
    socket.emit('invite-to-room', { roomId: currentRoomId, profileId, asCoAdmin });
    inviteInput.value = '';
    delete inviteInput.dataset.profileId;
    inviteResults.replaceChildren();
  }
  inviteBtn.addEventListener('click', () => doInvite(false));
  inviteCoBtn.addEventListener('click', () => doInvite(true));
  inviteInput.addEventListener('keydown', e => { if (e.key === 'Enter') doInvite(false); });
  inviteRow.appendChild(inviteInput); inviteRow.appendChild(inviteBtn); inviteRow.appendChild(inviteCoBtn);
  inviteRow.hidden = !currentRoomInfo.isPrivileged;
  panel.appendChild(inviteRow);

  /* Search selects an actual account (profile ID), never an ambiguous
     display name. The backend revalidates membership and permissions. */
  const inviteResults = document.createElement('div');
  inviteResults.className = 'rs-invite-results';
  inviteResults.hidden = !currentRoomInfo.isPrivileged;
  panel.appendChild(inviteResults);
  let inviteSearchTimer = null;
  let inviteSearchVersion = 0;
  function pfpSrc(name, avatar) {
    if (avatar) return avatar;
    if (typeof letterAvatarDataUrl === 'function' && typeof getTheme === 'function') {
      return letterAvatarDataUrl(name, getTheme(currentThemeId));
    }
    return '';
  }
  async function runInviteSearch(q) {
    const version = ++inviteSearchVersion;
    if (!q) { inviteResults.replaceChildren(); return; }
    try {
      const res = await fetch('/api/people/search?q=' + encodeURIComponent(q));
      if (!res.ok) throw new Error('People search failed');
      const found = await res.json();
      if (version !== inviteSearchVersion || q !== inviteInput.value.trim()) return;
      const people = (Array.isArray(found) ? found : []).filter(p => p.profileId && p.profileId !== myProfileId);
      inviteResults.replaceChildren();
      if (!people.length) { inviteResults.textContent = 'No matching people'; inviteResults.classList.add('rs-invite-empty'); return; }
      inviteResults.classList.remove('rs-invite-empty');
      people.forEach(p => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'rs-invite-result-row';
        row.setAttribute('aria-label', 'Select ' + p.name + ' to invite');
        const img = document.createElement('img');
        img.className = 'rs-invite-result-pfp';
        img.alt = '';
        img.src = pfpSrc(p.name, p.avatar);
        const name = document.createElement('span');
        name.className = 'rs-invite-result-name'; name.textContent = p.name;
        if (p.profileId) {
          name.title = `Open ${p.name}'s profile`;
          name.addEventListener('click', e => {
            e.stopPropagation();
            if (typeof openProfilePage === 'function') openProfilePage(p.profileId);
          });
        }
        const status = document.createElement('span');
        status.className = 'rs-invite-result-status';
        status.textContent = p.isFriend ? 'Friend' : p.isFollowing ? 'Follows you' : '';
        row.appendChild(img); row.appendChild(name); row.appendChild(status);
        row.addEventListener('click', () => {
          inviteInput.value = p.name;
          inviteInput.dataset.profileId = p.profileId;
          inviteBtn.disabled = false; inviteCoBtn.disabled = false;
          inviteResults.replaceChildren();
          inviteInput.focus();
        });
        inviteResults.appendChild(row);
      });
    } catch {
      if (version === inviteSearchVersion) {
        inviteResults.replaceChildren();
        inviteResults.textContent = 'People search is unavailable right now';
        inviteResults.classList.add('rs-invite-empty');
      }
    }
  }
  inviteInput.addEventListener('input', e => {
    delete inviteInput.dataset.profileId;
    inviteBtn.disabled = true; inviteCoBtn.disabled = true;
    clearTimeout(inviteSearchTimer);
    const q = e.target.value.trim();
    inviteSearchTimer = setTimeout(() => runInviteSearch(q), 200);
  });

  const list = document.createElement('div');
  list.className = 'rs-members-list';
  const members = currentRoomInfo.members || [];
  if (!currentRoomInfo.isPrivileged) {
    list.innerHTML = '<div class="rs-empty">Member management is available to room admins.</div>';
  } else if (!members.length) {
    list.innerHTML = '<div class="rs-empty">No members yet</div>';
  }
  members.forEach(m => {
    const row = document.createElement('div');
    row.className = 'rs-member-row';
    const name = document.createElement('span');
    name.className = 'rs-member-name';
    name.textContent = m.name + (m.role !== 'member' ? ` · ${m.role}` : '');
    row.appendChild(name);

    const canManageMember = m.clientId !== clientId
      && (currentRoomInfo.isAdmin ? m.role !== 'admin' : currentRoomInfo.isCoAdmin && m.role === 'member');
    if (canManageMember) {
      const actions = document.createElement('div');
      actions.className = 'rs-member-actions';

      if (m.role === 'member') {
        const promoteBtn = document.createElement('button');
        promoteBtn.className = 'rs-action-btn rs-promote'; promoteBtn.textContent = 'Promote';
        promoteBtn.title = 'Make this member a co-admin';
        promoteBtn.addEventListener('click', () => socket.emit('promote-member', { roomId: currentRoomId, clientId: m.clientId }));
        actions.appendChild(promoteBtn);
      } else if (m.role === 'co-admin' && currentRoomInfo.isAdmin) {
        const demoteBtn = document.createElement('button');
        demoteBtn.className = 'rs-action-btn rs-promote'; demoteBtn.textContent = 'Demote';
        demoteBtn.title = 'Remove co-admin access';
        demoteBtn.addEventListener('click', () => socket.emit('demote-member', { roomId: currentRoomId, clientId: m.clientId }));
        actions.appendChild(demoteBtn);
      }

      const kickBtn = document.createElement('button');
      kickBtn.className = 'rs-action-btn rs-kick'; kickBtn.textContent = 'Kick';
      kickBtn.addEventListener('click', () => {
        socket.emit('kick-member', { roomId: currentRoomId, clientId: m.clientId });
      });
      actions.appendChild(kickBtn);

      const banSelect = document.createElement('select');
      banSelect.className = 'rs-ban-duration';
      BAN_DURATIONS.forEach(([v, l]) => {
        const opt = document.createElement('option'); opt.value = v; opt.textContent = l;
        banSelect.appendChild(opt);
      });
      actions.appendChild(banSelect);

      const banBtn = document.createElement('button');
      banBtn.className = 'rs-action-btn rs-ban'; banBtn.textContent = 'Ban';
      banBtn.addEventListener('click', () => {
        socket.emit('ban-member', { roomId: currentRoomId, clientId: m.clientId, duration: banSelect.value });
        row.remove();
      });
      actions.appendChild(banBtn);

      row.appendChild(actions);
    }
    list.appendChild(row);
  });
  panel.appendChild(list);

  const pendingRequests = currentRoomInfo.pendingRequests || [];
  if (currentRoomInfo.isPrivileged && pendingRequests.length) {
    const pendingLabel=document.createElement('div');
    pendingLabel.className='rs-section-label';
    pendingLabel.textContent='Join requests';
    panel.appendChild(pendingLabel);
    pendingRequests.forEach(request=>{
      const row=document.createElement('div');
      row.className='rs-ban-row rs-pending-row';
      const label=document.createElement('span');
      label.textContent=request.name;
      const actions=document.createElement('div');
      actions.className='rs-member-actions';
      const approve=document.createElement('button');
      approve.className='rs-action-btn rs-promote';
      approve.textContent='Approve';
      approve.addEventListener('click',()=>{
        socket.emit('respond-join',{roomId:currentRoomId,requesterClientId:request.clientId,approve:true});
        approve.disabled=true;approve.textContent='Sent';
      });
      const decline=document.createElement('button');
      decline.className='rs-action-btn rs-kick';
      decline.textContent='Decline';
      decline.addEventListener('click',()=>{
        socket.emit('respond-join',{roomId:currentRoomId,requesterClientId:request.clientId,approve:false});
        row.remove();
      });
      actions.appendChild(approve);actions.appendChild(decline);
      row.appendChild(label);row.appendChild(actions);
      panel.appendChild(row);
    });
  }

  const bans = currentRoomInfo.bans || [];
  if (bans.length) {
    const bansLabel = document.createElement('div');
    bansLabel.className = 'rs-section-label'; bansLabel.textContent = 'Active bans';
    panel.appendChild(bansLabel);
    bans.forEach(b => {
      const row = document.createElement('div');
      row.className = 'rs-ban-row';
      const label=document.createElement('span');
      label.textContent = `${b.name} — until ${new Date(b.until).toLocaleString()}`;
      row.appendChild(label);
      if(currentRoomInfo.isAdmin){
        const unban=document.createElement('button');
        unban.className='rs-action-btn rs-promote';
        unban.textContent='Unban';
        unban.addEventListener('click',()=>{
          socket.emit('unban-member',{roomId:currentRoomId,clientId:b.clientId});
        });
        row.appendChild(unban);
      }
      panel.appendChild(row);
    });
  }

  if (currentRoomInfo.isAdmin) {
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'rs-delete-room-btn';
    deleteBtn.textContent = 'Delete Room';
    deleteBtn.addEventListener('click', () => {
      if (!confirm(`Delete "${currentRoomInfo.name}" for everyone? This can't be undone.`)) return;
      socket.emit('delete-room', { roomId: currentRoomId });
      settingsHost.replaceChildren();
      collapseRailSections();
    });
    panel.appendChild(deleteBtn);
  } else {
    const leaveBtn = document.createElement('button');
    leaveBtn.className = 'rs-leave-room-btn';
    leaveBtn.textContent = 'Leave Room';
    leaveBtn.addEventListener('click', () => {
      if (!confirm(`Leave "${currentRoomInfo.name}"?`)) return;
      socket.emit('leave-room',{roomId:currentRoomId});
      settingsHost.replaceChildren();
      collapseRailSections();
    });
    panel.appendChild(leaveBtn);
  }

  settingsHost.appendChild(panel);
  openRailSection('roomsettings');
}
(function wireRoomLabel() {
  const labelEl = document.getElementById('current-room-label');
  if (labelEl) labelEl.addEventListener('click', () => { if (currentRoomId !== 'general') openRoomSettings(labelEl); });
})();

function switchToRoom(roomId) {
  if (roomId === currentRoomId) return;
  socket.emit('switch-room', { roomId });
  collapseRailSections();
  if (typeof showChatView === 'function') showChatView();
}

/* ── notifications ── */
function renderNotiList() {
  const list = $('noti-list');
  list.innerHTML = '';
  if (!notificationsList.length) {
    list.innerHTML = '<div class="noti-empty">No notifications</div>';
    updateNotiBadge();
    return;
  }
  notificationsList.forEach(n => {
    const row = document.createElement('div');
    row.className = 'noti-row' + (n.read ? '' : ' unread');

    const text = document.createElement('div');
    text.className = 'noti-row-text';
    if (n.type === 'join-request') {
      text.innerHTML = `<b>${escapeHtml(n.fromName)}</b> wants to join <b>${escapeHtml(n.roomName)}</b> ${escapeHtml(n.roomIcon||'')}`;
    } else if (n.type === 'join-approved') {
      text.innerHTML = `You were approved to join <b>${escapeHtml(n.roomName)}</b> ${escapeHtml(n.roomIcon||'')}`;
    } else if (n.type === 'join-denied') {
      text.innerHTML = `Your request to join <b>${escapeHtml(n.roomName)}</b> was declined`;
    } else if (n.type === 'room-invite') {
      text.innerHTML = `<b>${escapeHtml(n.fromName)}</b> invited you to join <b>${escapeHtml(n.roomName)}</b> ${escapeHtml(n.roomIcon||'')}`;
    } else if (n.type === 'coadmin-invite') {
      text.innerHTML = `<b>${escapeHtml(n.fromName)}</b> wants to make you co-admin of <b>${escapeHtml(n.roomName)}</b> ${escapeHtml(n.roomIcon||'')}`;
    } else if (n.type === 'invite-accepted') {
      text.innerHTML = `<b>${escapeHtml(n.fromName)}</b> accepted your invite to <b>${escapeHtml(n.roomName)}</b>`;
    } else if (n.type === 'kicked') {
      text.innerHTML = `You were removed from <b>${escapeHtml(n.roomName)}</b>`;
    } else if (n.type === 'banned') {
      text.innerHTML = `You were banned from <b>${escapeHtml(n.roomName)}</b> until ${new Date(n.until).toLocaleString()}`;
    } else if (n.type === 'follow') {
      text.innerHTML = `<b>${escapeHtml(n.fromName)}</b> followed you`;
    } else if (n.type === 'dm-request') {
      text.innerHTML = `<b>${escapeHtml(n.fromName)}</b> wants to message you`;
    } else if (n.type === 'dm-accepted') {
      text.innerHTML = `<b>${escapeHtml(n.fromName)}</b> accepted your message request`;
    } else if (n.type === 'invite-declined') {
      text.innerHTML = `<b>${escapeHtml(n.fromName)}</b> declined your invite to <b>${escapeHtml(n.roomName)}</b>`;
    } else {
      text.textContent = n.text || '';
    }
    row.appendChild(text);

    const time = document.createElement('div');
    time.className = 'noti-row-time';
    time.textContent = timeAgoShort(n.ts);
    row.appendChild(time);

    const actionable = n.type === 'join-request' || n.type === 'room-invite' || n.type === 'coadmin-invite' || n.type === 'dm-request';
    const opensProfile = (n.type === 'follow' || n.type === 'dm-request' || n.type === 'dm-accepted') && !!n.fromProfileId;
    if (opensProfile) row.classList.add('noti-row-clickable');

    if (actionable) {
      const actions = document.createElement('div');
      actions.className = 'noti-row-actions';
      const respond = approve => {
        if (n.type === 'join-request') {
          socket.emit('respond-join', { roomId: n.roomId, requesterClientId: n.fromClientId, approve });
        } else if (n.type === 'dm-request') {
          socket.emit('dm-respond', { threadKey: n.threadKey, approve });
        } else {
          socket.emit('respond-invite', { roomId: n.roomId, approve });
        }
        // requests/invites disappear once actioned, so they can't be re-accepted/re-declined
        socket.emit('dismiss-notification', { id: n.id });
        notificationsList = notificationsList.filter(x => x.id !== n.id);
        renderNotiList();
      };
      const accept = document.createElement('button');
      accept.className = 'noti-accept-btn'; accept.textContent = 'Accept';
      accept.addEventListener('click', e => { e.stopPropagation(); respond(true); });
      const deny = document.createElement('button');
      deny.className = 'noti-deny-btn'; deny.textContent = 'Deny';
      deny.addEventListener('click', e => { e.stopPropagation(); respond(false); });
      actions.appendChild(accept); actions.appendChild(deny);
      row.appendChild(actions);
      // dm-request also opens the requester's profile on a row click
      // outside the buttons (stopPropagation above keeps them separate)
      if (opensProfile) row.addEventListener('click', () => openProfilePage(n.fromProfileId));
    } else if (opensProfile || !n.read) {
      // one listener covers both: open the profile if this notification
      // links to one, and mark it read either way — previously these
      // were two separate listeners that both fired on every click
      row.addEventListener('click', () => {
        if (opensProfile) openProfilePage(n.fromProfileId);
        if (!n.read) { socket.emit('mark-notification-read', { id: n.id }); n.read = true; renderNotiList(); }
      });
    }

    list.appendChild(row);
  });
  updateNotiBadge();
}
function updateNotiBadge() {
  const badge = $('rail-noti-badge');
  if (badge) badge.hidden = !notificationsList.some(n => !n.read);
}

/* ── Sidebar discovery: rooms and people ── */
let roomSearchTimer = null;
let pendingRoomJoinButton = null;
let activeSidebarSearchKind = 'rooms';
let lastPeopleSearchQuery = '';
function setSidebarSearchKind(kind, rerun=true) {
  activeSidebarSearchKind = kind === 'people' ? 'people' : 'rooms';
  const people = activeSidebarSearchKind === 'people';
  document.querySelectorAll('[data-search-kind]').forEach(tab => {
    const active = tab.dataset.searchKind === activeSidebarSearchKind;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  $('room-search-input').placeholder = people ? 'Search people to add...' : 'Search rooms...';
  $('room-search-input').setAttribute('aria-label', people ? 'Search people' : 'Search rooms');
  $('room-search-results').classList.toggle('hidden', people);
  $('people-search-results').classList.toggle('hidden', !people);
  if (rerun) {
    const query = $('room-search-input').value.trim();
    if (people) runPeopleSearch(query);
    else runRoomSearch(query);
  }
}
async function runRoomSearch(q) {
  const query=String(q||'').trim();
  try {
    const res = await fetch('/api/rooms/search?q=' + encodeURIComponent(query));
    if (!res.ok) throw new Error('Room search failed');
    const rooms=await res.json();
    if(query!==$('room-search-input').value.trim()||activeSidebarSearchKind!=='rooms')return;
    renderRoomSearchResults(Array.isArray(rooms)?rooms:[]);
  } catch {
    if(query===$('room-search-input').value.trim()&&activeSidebarSearchKind==='rooms')renderRoomSearchResults([]);
  }
}
function renderRoomSearchResults(rooms) {
  const box = $('room-search-results');
  box.replaceChildren();
  const myIds = new Set(myRooms.map(r => r.id));
  const roomResults = (rooms || []).filter(r => !myIds.has(r.id));
  if (!roomResults.length) {
    box.textContent = $('room-search-input').value.trim() ? 'No matching rooms' : 'Search for a room to join';
    box.classList.add('room-search-empty');
    return;
  }
  box.classList.remove('room-search-empty');
  roomResults.forEach(r => {
    const row = document.createElement('div');
    row.className = 'room-search-row';
    const icon = document.createElement('span');
    icon.className = 'room-search-row-icon'; icon.textContent = r.icon || '💬';
    row.appendChild(icon);
    const info = document.createElement('div');
    info.className = 'room-search-row-info';
    const name = document.createElement('div');
    name.className = 'room-search-row-name'; name.textContent = r.name;
    const meta = document.createElement('div');
    meta.className = 'room-search-row-meta'; meta.textContent = `${r.memberCount} member${r.memberCount===1?'':'s'}`;
    info.appendChild(name); info.appendChild(meta);
    row.appendChild(info);
    const btn = document.createElement('button');
    btn.className = 'room-search-join-btn'; btn.textContent = 'Ask to join';
    btn.addEventListener('click', () => {
      if (pendingRoomJoinButton) return;
      btn.disabled = true; btn.textContent = 'Sending…';
      pendingRoomJoinButton = btn;
      socket.emit('request-join', { roomId: r.id });
    });
    row.appendChild(btn);
    box.appendChild(row);
  });
}
function runPeopleSearch(q) {
  const query = String(q || '').trim();
  lastPeopleSearchQuery = query;
  if (!query) {
    $('people-search-results').replaceChildren();
    $('people-search-results').textContent = 'Search by a person\'s name to find and add them';
    return;
  }
  $('people-search-results').textContent = 'Searching…';
  socket.emit('search-people', { q: query });
}
function renderPeopleSearchResults(people, query) {
  const box = $('people-search-results');
  box.classList.remove('people-search-empty');
  box.replaceChildren();
  const results = (people || []).filter(person => person.profileId && person.profileId !== myProfileId);
  if (!results.length) {
    box.textContent = query ? 'No people matched that search' : 'Search by a person\'s name to find and add them';
    box.classList.add('people-search-empty');
    return;
  }
  box.classList.remove('people-search-empty');
  results.forEach(person => {
    const row = document.createElement('article');
    row.className = 'people-search-row';
    const avatar = document.createElement('img');
    avatar.className = 'people-search-avatar';
    avatar.alt = '';
    avatar.src = person.avatar || (typeof letterAvatarDataUrl === 'function'
      ? letterAvatarDataUrl(person.name, getTheme(currentThemeId)) : 'favicon-32.png');
    const info = document.createElement('div');
    info.className = 'people-search-info';
    const name = document.createElement('button');
    name.type = 'button';
    name.className = 'people-search-name';
    name.textContent = person.name;
    name.addEventListener('click', () => {
      if (typeof openProfilePage === 'function') openProfilePage(person.profileId);
    });
    const relation = document.createElement('span');
    relation.className = 'people-search-relation';
    relation.textContent = person.isFriend ? 'Friends'
      : person.isFollowing ? 'Following'
      : person.isFollowedByViewer ? 'Follows you' : 'Discover people';
    info.appendChild(name); info.appendChild(relation);
    const follow = document.createElement('button');
    follow.type = 'button';
    follow.className = 'people-search-follow';
    follow.textContent = !myProfileId ? 'Set up profile' : person.isFollowing ? 'Unfollow'
      : person.isFollowedByViewer ? 'Follow back' : 'Add friend';
    follow.disabled = !myProfileId;
    follow.title = !myProfileId ? 'Set up a 4-digit profile code to follow people' : '';
    follow.setAttribute('aria-label', person.isFollowing ? 'Unfollow ' + person.name : 'Follow ' + person.name);
    follow.addEventListener('click', e => {
      e.stopPropagation();
      follow.disabled = true;
      follow.textContent = 'Saving…';
      socket.emit(person.isFollowing ? 'unfollow-profile' : 'follow-profile', { profileId: person.profileId });
    });
    row.appendChild(avatar); row.appendChild(info); row.appendChild(follow);
    row.addEventListener('dblclick', () => {
      if (typeof openProfilePage === 'function') openProfilePage(person.profileId);
    });
    box.appendChild(row);
  });
}

/* ── socket handlers (sidebar-relevant only; app.js handles the
   message-pane parts of room-history separately) ── */
socket.on('my-rooms', list => {
  myRooms = list;
  const mine = myRooms.find(r => r.id === currentRoomId);
  if (mine) currentRoomInfo = mine;
  renderRoomList();
  updateCurrentRoomLabel();
});
socket.on('notifications', list => { notificationsList = list; renderNotiList(); });
socket.on('info-msg', message => {
  if (!pendingRoomJoinButton) return;
  if (/^Request sent to join /i.test(String(message || ''))) {
    pendingRoomJoinButton.textContent = 'Requested';
    pendingRoomJoinButton.disabled = true;
    pendingRoomJoinButton = null;
  }
});
socket.on('error-msg', () => {
  if (!pendingRoomJoinButton) return;
  pendingRoomJoinButton.textContent = 'Ask to join';
  pendingRoomJoinButton.disabled = false;
  pendingRoomJoinButton = null;
});
socket.on('people-search-results', data => {
  if (!isRailSectionOpen('roomsearch') || activeSidebarSearchKind !== 'people') return;
  if (String(data.query || '').toLowerCase() !== $('room-search-input').value.trim().toLowerCase()) return;
  renderPeopleSearchResults(data.people || [], data.query || '');
});
socket.on('profile-data', () => {
  if (!isRailSectionOpen('roomsearch') || activeSidebarSearchKind !== 'people') return;
  const q = $('room-search-input').value.trim();
  if (q && q === lastPeopleSearchQuery) runPeopleSearch(q);
});
socket.on('notification', n => {
  notificationsList.unshift(n);
  renderNotiList();
  showToast(
    n.type === 'join-request' ? `${n.fromName} wants to join ${n.roomName}` :
    n.type === 'join-approved' ? `You're in — ${n.roomName}` :
    n.type === 'join-denied' ? `Request to join ${n.roomName} was declined` :
    n.type === 'room-invite' ? `${n.fromName} invited you to ${n.roomName}` :
    n.type === 'coadmin-invite' ? `${n.fromName} wants to make you co-admin of ${n.roomName}` :
    n.type === 'invite-accepted' ? `${n.fromName} joined ${n.roomName}` :
    n.type === 'kicked' ? `You were removed from ${n.roomName}` :
    n.type === 'banned' ? `You were banned from ${n.roomName}` :
    n.type === 'follow' ? `${n.fromName} followed you` :
    n.type === 'dm-request' ? `${n.fromName} wants to message you` :
    n.type === 'dm-accepted' ? `${n.fromName} accepted your message request` :
    n.type === 'invite-declined' ? `${n.fromName} declined your invite to ${n.roomName}` : 'New notification'
  );
});
socket.on('room-created', room => {
  showToast(`Room "${room.name}" created — you're the admin`);
  touchRoomRecency(room.id);
  switchToRoom(room.id);
});
socket.on('room-updated', room => {
  const idx = myRooms.findIndex(r => r.id === room.id);
  if (idx !== -1) myRooms[idx] = room; else myRooms.push(room);
  if (room.id === currentRoomId) currentRoomInfo = room;
  if(room.id===currentRoomId&&isRailSectionOpen('roomsettings')){
    openRoomSettings($('current-room-label'));
  }
  renderRoomList();
  updateCurrentRoomLabel();
});
socket.on('room-deleted', ({ roomId }) => {
  myRooms = myRooms.filter(r => r.id !== roomId);
  document.querySelectorAll('.room-settings-panel').forEach(p => p.remove());
  renderRoomList();
  if (currentRoomId === roomId) {
    showToast('This room was deleted');
    switchToRoom('general');
  }
});
/* You were kicked/banned out of the room you're actively looking at
   right now — the room itself still exists for everyone else, so
   this bounces just your own view back to general rather than
   treating it as deleted. */
socket.on('removed-from-room', ({ roomId }) => {
  if (currentRoomId === roomId) switchToRoom('general');
});
socket.on('room-history', ({ roomId, room }) => {
  currentRoomId = roomId;
  currentRoomInfo = room;
  touchRoomRecency(roomId);
  updateCurrentRoomLabel();
  renderRoomList();
});
socket.on('info-msg', msg => showToast(msg));
socket.on('unread-update', ({ roomId, count } = {}) => {
  if (!roomId) return;
  unreadMap[roomId] = count || 0;
  renderRoomList();
});

function showToast(msg) {
  let t = document.getElementById('gc-toast');
  if (!t) { t = document.createElement('div'); t.id = 'gc-toast'; t.className = 'gc-toast'; document.body.appendChild(t); }
  t.textContent = msg;
  clearTimeout(showToast._t);
  requestAnimationFrame(() => t.classList.add('show'));
  showToast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ── rail interactions ── */
let activeRailFlyout=null, activeRailMarker=null, activeRailSection=null;
const railPanelTitles={notis:'Notifications',rooms:'Your rooms',roomsearch:'Discover',friends:'Friends',profile:'Your profile',profilepage:'Profile',roomsettings:'Room settings',recentlydeleted:'Recently deleted'};
function isRailSectionOpen(name){
 return !!activeRailSection && activeRailSection.dataset.section===name && !$('rail-context-panel').classList.contains('hidden');
}
function openRailSection(name){
 const section=document.querySelector('.rail-section[data-section="'+name+'"]');
 if(!section)return;
 if(activeRailSection===section)return;
 toggleRailSection(name);
}
function collapseRailSections(){
 if(activeRailSection?.dataset.section==='profilepage'&&typeof clearProfileViewTheme==='function')clearProfileViewTheme();
 if(activeRailFlyout&&activeRailMarker&&activeRailMarker.parentNode){activeRailMarker.parentNode.insertBefore(activeRailFlyout,activeRailMarker);activeRailMarker.remove();}
 activeRailFlyout=null;activeRailMarker=null;activeRailSection=null;
 document.querySelectorAll('.rail-section.section-expanded').forEach(s=>s.classList.remove('section-expanded'));
 const p=$('rail-context-panel');if(p){p.classList.add('hidden');p.setAttribute('aria-hidden','true');}
 const c=$('rail-context-content');if(c)c.replaceChildren();const rail=$('side-rail');if(rail)rail.classList.remove('pinned');
}
function toggleRailSection(name){
 const section=document.querySelector('.rail-section[data-section="'+name+'"]');if(!section)return;if(activeRailSection===section){collapseRailSections();return;}collapseRailSections();
 const flyout=section.querySelector('.rail-flyout'),panel=$('rail-context-panel'),content=$('rail-context-content');if(!flyout||!panel||!content)return;
 activeRailMarker=document.createComment('GlassChat panel origin');flyout.before(activeRailMarker);activeRailFlyout=flyout;activeRailSection=section;section.classList.add('section-expanded');
 $('rail-context-title').textContent=railPanelTitles[name]||'GlassChat';content.appendChild(flyout);panel.classList.remove('hidden');panel.setAttribute('aria-hidden','false');if(name==='roomsearch')setTimeout(()=>$('room-search-input').focus(),90);
}
if($('rail-context-close'))$('rail-context-close').addEventListener('click',collapseRailSections);
if($('rail-notis-btn'))$('rail-notis-btn').addEventListener('click',()=>toggleRailSection('notis'));
if($('rail-rooms-btn'))$('rail-rooms-btn').addEventListener('click',()=>toggleRailSection('rooms'));
if($('rail-search-btn'))$('rail-search-btn').addEventListener('click',()=>{
 openRailSection('roomsearch');
 $('room-search-input').value='';
 setSidebarSearchKind('rooms');
 runRoomSearch('');
});
if($('rail-friends-btn'))$('rail-friends-btn').addEventListener('click',()=>{if(typeof openFriendsPage==='function')openFriendsPage();else openRailSection('friends');});
if($('create-room-btn'))$('create-room-btn').addEventListener('click',()=>{$('create-room-form').classList.toggle('hidden');if(!$('create-room-form').classList.contains('hidden'))$('create-room-input').focus();});
function submitCreateRoom(){const val=$('create-room-input').value.trim();if(!val)return;socket.emit('create-room',{name:val});$('create-room-input').value='';$('create-room-form').classList.add('hidden');}
if($('create-room-submit'))$('create-room-submit').addEventListener('click',submitCreateRoom);
if($('create-room-input'))$('create-room-input').addEventListener('keydown',e=>{if(e.key==='Enter')submitCreateRoom();});
if($('room-search-input'))$('room-search-input').addEventListener('input',e=>{
 clearTimeout(roomSearchTimer);
 const q=e.target.value;
 roomSearchTimer=setTimeout(()=>activeSidebarSearchKind==='people'?runPeopleSearch(q):runRoomSearch(q),160);
});
if($('rail-search-tabs'))$('rail-search-tabs').addEventListener('click',e=>{
 const tab=e.target.closest('[data-search-kind]');
 if(!tab)return;
 setSidebarSearchKind(tab.dataset.searchKind);
});
// Context panels stay open while the user works in chat; they close only
// from the panel close button or when another sidebar destination is chosen.
function openMobileRail(){$('side-rail').classList.add('mobile-open');}function closeMobileRail(){$('side-rail').classList.remove('mobile-open');collapseRailSections();}
if($('rail-toggle-btn'))$('rail-toggle-btn').addEventListener('click',()=>{$('side-rail').classList.contains('mobile-open')?closeMobileRail():openMobileRail();});
if($('profile-rail-toggle-btn'))$('profile-rail-toggle-btn').addEventListener('click',()=>toggleRailSection('profile'));
if($('rail-backdrop'))$('rail-backdrop').addEventListener('click',closeMobileRail);
function gcIsTypingTarget(t){return !!t.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]');}
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){if(activeRailSection){collapseRailSections();return;}const b=$('search-bar');if(b&&b.classList.contains('open')){$('search-input').value='';$('search-input').dispatchEvent(new Event('input',{bubbles:true}));$('search-btn').click();}return;}
 if(gcIsTypingTarget(e.target)||e.altKey)return;
 if(e.key==='/'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();if($('chat-screen').classList.contains('hidden'))return;if(!$('search-bar').classList.contains('open'))$('search-btn').click();setTimeout(()=>$('search-input').focus(),0);}
 else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if($('chat-screen').classList.contains('hidden'))return;openRailSection('roomsearch');setSidebarSearchKind('rooms');setTimeout(()=>$('room-search-input').focus(),0);}
});
