pub fn start() {
    let _a = tracing::info_span!("agent.forgotten");
    let _b = tracing::info_span!(
        "agent.vision.read",
        status = 1
    );
    let _c = tracing::info_span!("agent.run.confirm");
    let _d = tracing::info_span!("agent.heartbeat");
    let _e = tracing::info_span!("agent.http.stream");
}

#[cfg(test)]
mod tests {
    #[test]
    fn t() {
        let _ = tracing::info_span!("agent.only_in_a_test");
    }
}
