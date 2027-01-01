package in.kaamsetu.api.booking;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record RespondToRequest(
        @NotBlank @Size(max = 80) String actorId,
        @NotNull Decision decision
) {
    public enum Decision { ACCEPT, DECLINE }
}
