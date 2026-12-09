# P-101 virtual assessment workspace

VIRTUAL PRELIMINARY ASSESSMENT — PHYSICAL VERIFICATION REQUIRED. Telemetry is simulated, not live industrial data. Monitoring limits are illustrative, not engineering-approved.

Open **Assess** or press **V**. `?panel=assessment` opens the register; `?assessment=<record-id>` opens a saved record in the same browser profile and origin. The equipment pane can start a manual record. **Start Virtual Assessment** on an alert captures the current simulated sensor context and the alert's own historical evidence. If editable records already reference that alert, choose one to resume or explicitly start a separate assessment.

- **Overview:** edit the title, purpose, notes, and proposed priority. Draft text autosaves; the status indicator reports pending, saved, or failed writes.
- **Evidence:** captured values, provider time, rule version, limits, and trend histories do not change with the simulation. The separate current-telemetry section does. Use **Capture current evidence** to append another snapshot.
- **Components and Inspection Points:** set virtual review states and accept or reject suggestions. Selecting a point lets subsequent observations and pins refer to it.
- **Annotations:** choose **Place annotation**, then click a visible component surface. The numbered marker follows that same component in the installed or exploded model. Hidden or unloaded components do not display pins. Select a pin to edit its label/note, or filter by component.
- **Observations:** choose an authored template or enter free text, choose the category, then add it to the record.
- **Summary:** review progress, complete with confirmation, reopen a completed assessment with a reason, or archive it. Reopening retains the completed revision. Archiving makes the record read-only.

## Quest
Right A still toggles the spatial panel; aim and pull Trigger to select controls or place pins. **Assessment** opens the register/current record. Browse the overview, historical evidence, and inspection points. Cycle phrases and select **Add observation** to record one. The headset uses templates only: free text, backup files, and completion/revision dialogs are desktop functions. **Locate P-101** is available if the equipment is out of reach.

## Local records
IndexedDB saves records in this browser profile and origin, not to an account or a backend. If it is unavailable at startup, the session uses memory and displays a backup reminder. Import/export uses versioned JSON, not a maintenance report; import is additive and rejects conflicting IDs. Changing the tunnel hostname changes the browser storage origin.
