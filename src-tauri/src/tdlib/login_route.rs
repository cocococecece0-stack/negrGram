//! Per-client route gate. Local TDLib initialization never needs the network.
//! A failed or pending route choice must not silently become a direct login.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Choice {
    #[default]
    Undecided,
    Pending,
    Failed,
    Allowed,
}

pub(super) struct LoginRoute {
    choice: Choice,
    available: bool,
    reported: bool,
}
impl Default for LoginRoute {
    fn default() -> Self {
        Self {
            choice: Choice::Undecided,
            available: true,
            reported: false,
        }
    }
}
impl LoginRoute {
    pub(super) fn allowed(&self) -> bool {
        self.choice == Choice::Allowed
    }

    pub(super) fn begin(&mut self) -> bool {
        if self.choice == Choice::Pending {
            return false;
        }
        self.choice = Choice::Pending;
        true
    }

    pub(super) fn finish(&mut self, ok: bool) {
        self.choice = if ok { Choice::Allowed } else { Choice::Failed };
    }

    pub(super) fn cancel(&mut self) {
        self.choice = Choice::Undecided;
    }

    // Only an explicit auth submission or a locally restored session can open
    // an undecided route; neither overrides a pending/failed proxy choice.
    pub(super) fn authorize(&mut self) -> bool {
        if self.choice == Choice::Undecided {
            self.choice = Choice::Allowed;
        }
        self.choice == Choice::Allowed
    }

    pub(super) fn availability(&mut self, online: bool) {
        self.available = online;
    }

    pub(super) fn transition(&mut self) -> Option<bool> {
        let online = self.available && self.choice == Choice::Allowed;
        if self.reported == online {
            return None;
        }
        self.reported = online;
        Some(online)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn network_events_and_auth_cannot_override_a_route_in_progress_or_failed() {
        let mut gate = LoginRoute::default();
        gate.availability(true);
        assert_eq!(gate.transition(), None);
        assert!(gate.begin());
        assert!(!gate.begin());
        assert!(!gate.authorize());
        gate.finish(false);
        assert!(!gate.authorize());
        assert_eq!(gate.transition(), None);
        assert!(gate.begin());
        gate.finish(true);
        assert_eq!(gate.transition(), Some(true));
        gate.availability(false);
        assert_eq!(gate.transition(), Some(false));
        assert!(gate.authorize());
        assert_eq!(gate.transition(), None);
        gate.availability(true);
        assert_eq!(gate.transition(), Some(true));
    }
    #[test]
    fn explicit_direct_or_restored_session_can_open_once() {
        let mut gate = LoginRoute::default();
        assert!(gate.begin());
        gate.cancel();
        assert_eq!(gate.transition(), None);
        assert!(gate.authorize());
        assert_eq!(gate.transition(), Some(true));
        assert_eq!(gate.transition(), None);
    }
}
