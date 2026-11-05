
using System;

namespace NexmonAgent
{
    public class KeyboardInputEvent
    {
        public string DeviceId { get; set; }
        public string ApplicationId { get; set; }
        public string FieldId { get; set; }
        public string EventType { get; set; }

        public DateTime TimestampUtc { get; set; }
    }
}
