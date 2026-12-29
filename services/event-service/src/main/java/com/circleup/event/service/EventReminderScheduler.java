package com.circleup.event.service;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;

@Component
public class EventReminderScheduler {

    private final EventReminderService reminderService;
    private final boolean enabled;

    public EventReminderScheduler(
            EventReminderService reminderService,
            @Value("${circleup.reminders.enabled:true}") boolean enabled
    ) {
        this.reminderService = reminderService;
        this.enabled = enabled;
    }

    @Scheduled(fixedDelayString = "${circleup.reminders.poll-interval-ms:60000}")
    public void pollDueReminders() {
        if (!enabled) {
            return;
        }
        reminderService.processDueReminders(OffsetDateTime.now(ZoneOffset.UTC));
    }
}
