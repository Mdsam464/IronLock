# Helper: creates an isolated test device with a short active lock (for Impulse Break active-lock UI tests)
import os
import uuid
import json
import requests

BASE_URL = os.environ.get("EXPO_PUBLIC_BACKEND_URL").rstrip("/")

did = f"active-timer-test-{uuid.uuid4()}"
s = requests.Session()
reg = s.post(f"{BASE_URL}/api/devices/register", json={"device_id": did, "platform": "android"})
tok = reg.json().get("device_token")
st = s.post(
    f"{BASE_URL}/api/lock/start",
    json={"device_id": did, "duration_seconds": 600, "categories": ["trading"], "confirmation": "I AGREE"},
    headers={"Authorization": f"Bearer {tok}"},
)
print(json.dumps({"device_id": did, "token": tok, "start_status": st.status_code, "start_body": st.text[:300]}))
