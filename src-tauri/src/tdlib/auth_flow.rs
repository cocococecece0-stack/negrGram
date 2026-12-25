//! One coordinator per native TDLib client. A transport reply and the
//! corresponding state update can arrive in either order.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum Step {
    Parameters,
    Phone,
    Code,
    Password,
}

impl Step {
    pub(super) fn from_command(command: &str) -> Option<Self> {
        Some(match command {
            "params" => Self::Parameters,
            "setAuthenticationPhoneNumber" => Self::Phone,
            "checkAuthenticationCode" => Self::Code,
            "checkAuthenticationPassword" => Self::Password,
            _ => return None,
        })
    }

    pub(super) fn from_state(state: &str) -> Option<Self> {
        Some(match state {
            "authorizationStateWaitTdlibParameters" => Self::Parameters,
            "authorizationStateWaitPhoneNumber" => Self::Phone,
            "authorizationStateWaitCode" => Self::Code,
            "authorizationStateWaitPassword" => Self::Password,
            _ => return None,
        })
    }

    pub(super) fn label(self) -> &'static str {
        match self {
            Self::Parameters => "WaitTdlibParameters",
            Self::Phone => "WaitPhoneNumber",
            Self::Code => "WaitCode",
            Self::Password => "WaitPassword",
        }
    }
}

#[derive(Default)]
pub(super) struct AuthFlow<Q> {
    step: Option<Step>,
    // True until the step changes or its request fails, even after an early OK.
    issued: bool,
    queued: Option<Q>,
    serial: u64,
    // The boolean marks whether the request still belongs to the current step.
    flight: Option<(u64, bool)>,
}

impl<Q> AuthFlow<Q> {
    pub(super) fn observe(&mut self, step: Option<Step>) {
        if self.step != step {
            self.step = step;
            self.issued = false;
            self.queued = None;
            if let Some((_, current)) = &mut self.flight {
                *current = false;
            }
        }
    }

    pub(super) fn occupied(&self) -> bool {
        self.issued || self.queued.is_some()
    }

    pub(super) fn offer(&mut self, step: Step, input: Q) {
        if self.step == Some(step) && !self.occupied() {
            self.queued = Some(input);
        }
    }

    pub(super) fn next(&mut self) -> Option<(Step, u64, Q)> {
        if self.flight.is_some() {
            return None;
        }
        let step = self.step?;
        let input = self.queued.take()?;
        self.serial += 1;
        self.issued = true;
        self.flight = Some((self.serial, true));
        Some((step, self.serial, input))
    }

    // Only a matching reply can release the single transport slot. A reply
    // from an earlier state must not reset the new state, even after A→B→A.
    pub(super) fn finish(&mut self, id: u64, failed: bool) -> bool {
        let Some((active_id, current)) = self.flight else {
            return false;
        };
        if active_id != id {
            return false;
        }
        self.flight = None;
        if current && failed {
            self.issued = false;
        }
        current
    }
}

#[cfg(test)]
mod tests {
    use super::{AuthFlow, Step::*};

    #[test]
    fn cached_and_manual_parameters_share_one_slot_even_after_ok() {
        let mut flow = AuthFlow::default();
        flow.offer(Parameters, "too early");
        assert!(flow.next().is_none());
        flow.observe(Some(Parameters));
        flow.offer(Parameters, "cached");
        flow.offer(Parameters, "manual");
        let (_, id, value) = flow.next().unwrap();
        assert_eq!(value, "cached");
        flow.observe(Some(Parameters));
        flow.offer(Parameters, "double click");
        assert!(flow.finish(id, false));
        flow.offer(Parameters, "late click");
        assert!(flow.next().is_none());
        flow.observe(Some(Phone));
        flow.offer(Parameters, "stale");
        assert!(flow.next().is_none());
    }

    #[test]
    fn next_step_waits_for_prior_reply_without_losing_first_input() {
        let mut flow = AuthFlow::default();
        flow.observe(Some(Phone));
        flow.offer(Phone, "first");
        let (_, phone, _) = flow.next().unwrap();
        flow.observe(Some(Code));
        flow.offer(Code, "first code");
        flow.offer(Code, "repeat code");
        assert!(flow.next().is_none());
        assert!(!flow.finish(phone + 1, true));
        assert!(flow.next().is_none());
        assert!(!flow.finish(phone, true)); // old state, don't surface old error
        let (_, code, input) = flow.next().unwrap();
        assert_eq!(input, "first code");
        assert!(flow.finish(code, true));
        flow.offer(Code, "corrected");
        assert_eq!(flow.next().unwrap().2, "corrected");
    }

    #[test]
    fn invalid_input_can_be_retried_for_each_step() {
        for step in [Parameters, Phone, Code, Password] {
            let mut flow = AuthFlow::default();
            flow.observe(Some(step));
            flow.offer(step, "bad");
            let (_, first, _) = flow.next().unwrap();
            assert!(flow.finish(first, true));
            flow.offer(step, "retry");
            let (_, second, _) = flow.next().unwrap();
            assert_ne!(first, second);
            assert!(!flow.finish(first, true));
            assert!(flow.finish(second, false));
            flow.observe(Some(step));
            flow.offer(step, "repeat after ok");
            assert!(flow.next().is_none());
        }
    }

    #[test]
    fn obsolete_queued_inputs_are_discarded_on_another_transition() {
        let mut flow = AuthFlow::default();
        flow.observe(Some(Phone));
        flow.offer(Phone, "phone");
        let (_, id, _) = flow.next().unwrap();
        flow.observe(Some(Code));
        flow.offer(Code, "queued");
        flow.observe(None); // Closing, Closed, Ready, or unknown new phase
        assert!(!flow.finish(id, false));
        assert!(flow.next().is_none());
    }
}
