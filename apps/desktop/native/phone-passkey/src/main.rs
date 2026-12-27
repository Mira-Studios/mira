// One browser-approved WebAuthn operation per process. No session data on disk.
use serde_json::{json, Value};
use std::io::{self, BufRead};
use webauthn_authenticator_rs::{
    cable::connect_cable_authenticator,
    transport::Token,
    types::{CableRequestType, CableState, EnrollSampleStatus},
    ui::UiCallback,
};

#[derive(Debug)]
struct Browser;
impl UiCallback for Browser {
    fn request_pin(&self) -> Option<String> {
        None
    }
    fn request_touch(&self) {}
    fn processing(&self) {}
    fn fingerprint_enrollment_feedback(&self, _: u32, _: Option<EnrollSampleStatus>) {}
    fn cable_status_update(&self, _: CableState) {}
    fn cable_qr_code(&self, _: CableRequestType, url: String) {
        println!("{}", json!({"qr":url}));
        // The isolated Electron test checks the real QR and cancellation without
        // requesting Bluetooth access or involving a user's device.
        #[cfg(debug_assertions)]
        if std::env::var_os("MIRA_TEST_PAUSE_BEFORE_BLUETOOTH").is_some() {
            std::thread::sleep(std::time::Duration::from_secs(30));
            std::process::exit(1);
        }
    }
    fn dismiss_qr_code(&self) {
        println!("{}", json!({"connected":true}));
    }
}

#[tokio::main(worker_threads = 2)]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let line = io::stdin()
        .lock()
        .lines()
        .next()
        .ok_or("missing request")??;
    let input: Value = serde_json::from_str(&line)?;
    let command: Vec<u8> = serde_json::from_value(input["command"].clone())?;
    let kind = match command.first() {
        Some(1) => CableRequestType::DiscoverableMakeCredential,
        Some(2) => CableRequestType::GetAssertion,
        _ => return Err("unexpected operation".into()),
    };
    tokio::time::timeout(std::time::Duration::from_secs(125), exchange(kind, command)).await?
}

async fn exchange(
    kind: CableRequestType,
    command: Vec<u8>,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut phone = connect_cable_authenticator(kind, &Browser)
        .await
        .map_err(|_| "connection failed")?;
    let response = phone
        .token
        .transmit_raw(&command, &Browser)
        .await
        .map_err(|_| "request failed")?;
    println!("{}", json!({"response":response}));
    Ok(())
}
