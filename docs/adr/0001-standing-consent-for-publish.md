# Standing consent for publish, given per machine and carried out by the host

Publish used to need the researcher's confirmation every time, which made frequent sharing between collaborators impractical. We let a researcher replace that confirmation with a standing consent, the publish mode (`ask`, `onSync`, `auto`): under `auto` the researcher's own software (the extension or plugin) publishes after every reported stage and the next stage waits for it. The agent still never publishes: a publish an agent asks for needs the confirmation in every mode.

## Considered options

- **Publish inside the agent's `report` command.** No waiting and no host needed, but the push would run in the agent's process with a setting the agent can write. Rejected: it ends "the agent never publishes".
- **A setting shared in `.research-assistant.json`.** One switch for the whole project, but a collaborator's machine would start publishing without that collaborator's consent, and the consent could arrive through a pull. Rejected: the mode is read only from the researcher's own settings on this machine, never from the project.
- **The host publishing whenever it notices a report.** Simpler, but it races with the next stage, whose unreported edits block publish. Rejected in favour of the next stage waiting.

## Consequences

- Automatic publish works only while the product is open; a loop driven from a bare terminal does not publish.
- A conflict pauses the loop for the researchers, as with any publish. Failed checks or an unreachable remote skip the publish and the loop goes on; the next reported stage tries again.
- Automatic publishes write no handoff, so a handoff still means a deliberate handing over of work.
