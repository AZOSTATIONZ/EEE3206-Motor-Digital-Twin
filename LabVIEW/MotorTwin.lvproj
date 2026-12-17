<?xml version='1.0' encoding='UTF-8'?>
<Project Type="Project" LVVersion="26008000">
	<Property Name="NI.LV.All.SaveVersion" Type="Str">26.0</Property>
	<Property Name="NI.LV.All.SourceOnly" Type="Bool">true</Property>
	<Property Name="NI.Project.Description" Type="Str">EEE3206 Three-Phase Induction Motor Digital Twin - LabVIEW monitoring application. Milestone 1: data model and core processing (starter-state decoding, three-phase voltage processing, temperature processing) with a framework-free test suite (Tests\Run All MDT Tests.vi).</Property>
	<Item Name="My Computer" Type="My Computer">
		<Property Name="server.app.propertiesEnabled" Type="Bool">true</Property>
		<Property Name="server.control.propertiesEnabled" Type="Bool">true</Property>
		<Property Name="server.tcp.enabled" Type="Bool">false</Property>
		<Property Name="server.tcp.port" Type="Int">0</Property>
		<Property Name="server.tcp.serviceName" Type="Str">My Computer/VI Server</Property>
		<Property Name="server.tcp.serviceName.default" Type="Str">My Computer/VI Server</Property>
		<Property Name="server.vi.callsEnabled" Type="Bool">true</Property>
		<Property Name="server.vi.propertiesEnabled" Type="Bool">true</Property>
		<Property Name="specify.custom.address" Type="Bool">false</Property>
		<Item Name="Dashboard" Type="Folder">
			<Item Name="MDT Snapshot JSON.vi" Type="VI" URL="../SubVIs/Dashboard/MDT Snapshot JSON.vi"/>
			<Item Name="MDT Alarm History.vi" Type="VI" URL="../SubVIs/Dashboard/MDT Alarm History.vi"/>
			<Item Name="MDT Classify Alarm Event.vi" Type="VI" URL="../SubVIs/Dashboard/MDT Classify Alarm Event.vi"/>
			<Item Name="MDT Dashboard Cycle.vi" Type="VI" URL="../SubVIs/Dashboard/MDT Dashboard Cycle.vi"/>
			<Item Name="Test MDT Dashboard Scenarios.vi" Type="VI" URL="../Tests/Dashboard/Test MDT Dashboard Scenarios.vi"/>
		</Item>
		<Item Name="Dashboard Tests" Type="Folder">
			<Item Name="Test MDT Alarm History.vi" Type="VI" URL="../Tests/Dashboard/Test MDT Alarm History.vi"/>
		</Item>
		<Item Name="Link" Type="Folder">
			<Item Name="MDT Check Link.vi" Type="VI" URL="../SubVIs/Link/MDT Check Link.vi"/>
			<Item Name="MDT Link Timing.vi" Type="VI" URL="../SubVIs/Link/MDT Link Timing.vi"/>
			<Item Name="MDT Monitor Cycle.vi" Type="VI" URL="../SubVIs/Link/MDT Monitor Cycle.vi"/>
			<Item Name="MDT Packet Sequence.vi" Type="VI" URL="../SubVIs/Link/MDT Packet Sequence.vi"/>
		</Item>
		<Item Name="Processing" Type="Folder">
			<Item Name="MDT Classify Band.vi" Type="VI" URL="../SubVIs/Processing/MDT Classify Band.vi"/>
			<Item Name="MDT Decode Starter.vi" Type="VI" URL="../SubVIs/Processing/MDT Decode Starter.vi"/>
			<Item Name="MDT Default Config.vi" Type="VI" URL="../SubVIs/Processing/MDT Default Config.vi"/>
			<Item Name="MDT Hysteresis Debounce.vi" Type="VI" URL="../SubVIs/Processing/MDT Hysteresis Debounce.vi"/>
			<Item Name="MDT Measurement Conditions.vi" Type="VI" URL="../SubVIs/Processing/MDT Measurement Conditions.vi"/>
			<Item Name="MDT Process Overload.vi" Type="VI" URL="../SubVIs/Processing/MDT Process Overload.vi"/>
			<Item Name="MDT Process Sample.vi" Type="VI" URL="../SubVIs/Processing/MDT Process Sample.vi"/>
			<Item Name="MDT Process Temperature.vi" Type="VI" URL="../SubVIs/Processing/MDT Process Temperature.vi"/>
			<Item Name="MDT Process Voltage Channel.vi" Type="VI" URL="../SubVIs/Processing/MDT Process Voltage Channel.vi"/>
			<Item Name="MDT Process Voltage.vi" Type="VI" URL="../SubVIs/Processing/MDT Process Voltage.vi"/>
			<Item Name="MDT Starter Sequence Rules.vi" Type="VI" URL="../SubVIs/Processing/MDT Starter Sequence Rules.vi"/>
			<Item Name="MDT Track Starter Sequence.vi" Type="VI" URL="../SubVIs/Processing/MDT Track Starter Sequence.vi"/>
			<Item Name="MDT Update Alarms.vi" Type="VI" URL="../SubVIs/Processing/MDT Update Alarms.vi"/>
			<Item Name="MDT Voltage Statistics.vi" Type="VI" URL="../SubVIs/Processing/MDT Voltage Statistics.vi"/>
		</Item>
		<Item Name="Simulation" Type="Folder">
			<Item Name="MDT Sim Link.vi" Type="VI" URL="../SubVIs/Simulation/MDT Sim Link.vi"/>
			<Item Name="MDT Sim Motor.vi" Type="VI" URL="../SubVIs/Simulation/MDT Sim Motor.vi"/>
			<Item Name="MDT Simulate Sample.vi" Type="VI" URL="../SubVIs/Simulation/MDT Simulate Sample.vi"/>
		</Item>
		<Item Name="Tests" Type="Folder">
			<Item Name="Test MDT Snapshot JSON.vi" Type="VI" URL="../Tests/Dashboard/Test MDT Snapshot JSON.vi"/>
			<Item Name="MDT Test Result.ctl" Type="VI" URL="../Tests/Support/MDT Test Result.ctl"/>
			<Item Name="MDT Test Summary.vi" Type="VI" URL="../Tests/Support/MDT Test Summary.vi"/>
			<Item Name="Run All MDT Tests.vi" Type="VI" URL="../Tests/Run All MDT Tests.vi"/>
			<Item Name="Test MDT Check Link.vi" Type="VI" URL="../Tests/Link/Test MDT Check Link.vi"/>
			<Item Name="Test MDT Classify Band.vi" Type="VI" URL="../Tests/Voltage/Test MDT Classify Band.vi"/>
			<Item Name="Test MDT Decode Starter.vi" Type="VI" URL="../Tests/Core/Test MDT Decode Starter.vi"/>
			<Item Name="Test MDT Default Config.vi" Type="VI" URL="../Tests/Core/Test MDT Default Config.vi"/>
			<Item Name="Test MDT Hysteresis Debounce.vi" Type="VI" URL="../Tests/Voltage/Test MDT Hysteresis Debounce.vi"/>
			<Item Name="Test MDT Integration Faults.vi" Type="VI" URL="../Tests/Integration/Test MDT Integration Faults.vi"/>
			<Item Name="Test MDT Integration Operation.vi" Type="VI" URL="../Tests/Integration/Test MDT Integration Operation.vi"/>
			<Item Name="Test MDT Link Timing.vi" Type="VI" URL="../Tests/Link/Test MDT Link Timing.vi"/>
			<Item Name="Test MDT Measurement Conditions.vi" Type="VI" URL="../Tests/Alarms/Test MDT Measurement Conditions.vi"/>
			<Item Name="Test MDT Monitor Cycle.vi" Type="VI" URL="../Tests/Link/Test MDT Monitor Cycle.vi"/>
			<Item Name="Test MDT Packet Sequence.vi" Type="VI" URL="../Tests/Link/Test MDT Packet Sequence.vi"/>
			<Item Name="Test MDT Process Overload.vi" Type="VI" URL="../Tests/Starter/Test MDT Process Overload.vi"/>
			<Item Name="Test MDT Process Sample.vi" Type="VI" URL="../Tests/Integration/Test MDT Process Sample.vi"/>
			<Item Name="Test MDT Process Temperature.vi" Type="VI" URL="../Tests/Temperature/Test MDT Process Temperature.vi"/>
			<Item Name="Test MDT Process Voltage Channel.vi" Type="VI" URL="../Tests/Voltage/Test MDT Process Voltage Channel.vi"/>
			<Item Name="Test MDT Process Voltage.vi" Type="VI" URL="../Tests/Voltage/Test MDT Process Voltage.vi"/>
			<Item Name="Test MDT Sim Link.vi" Type="VI" URL="../Tests/Simulation/Test MDT Sim Link.vi"/>
			<Item Name="Test MDT Sim Motor.vi" Type="VI" URL="../Tests/Simulation/Test MDT Sim Motor.vi"/>
			<Item Name="Test MDT Track Starter Sequence.vi" Type="VI" URL="../Tests/Starter/Test MDT Track Starter Sequence.vi"/>
			<Item Name="Test MDT Update Alarms.vi" Type="VI" URL="../Tests/Alarms/Test MDT Update Alarms.vi"/>
		</Item>
		<Item Name="Typedefs" Type="Folder">
			<Item Name="MDT Alarm Condition.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Alarm Condition.ctl"/>
			<Item Name="MDT Alarm Event Kind.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Alarm Event Kind.ctl"/>
			<Item Name="MDT Alarm Event.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Alarm Event.ctl"/>
			<Item Name="MDT Alarm.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Alarm.ctl"/>
			<Item Name="MDT Config.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Config.ctl"/>
			<Item Name="MDT Dashboard State.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Dashboard State.ctl"/>
			<Item Name="MDT Level.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Level.ctl"/>
			<Item Name="MDT Link Result.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Link Result.ctl"/>
			<Item Name="MDT Link State.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Link State.ctl"/>
			<Item Name="MDT Monitor.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Monitor.ctl"/>
			<Item Name="MDT Overload Result.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Overload Result.ctl"/>
			<Item Name="MDT Packet Kind.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Packet Kind.ctl"/>
			<Item Name="MDT Packet Verdict.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Packet Verdict.ctl"/>
			<Item Name="MDT Packet.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Packet.ctl"/>
			<Item Name="MDT Run Status.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Run Status.ctl"/>
			<Item Name="MDT Sample.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Sample.ctl"/>
			<Item Name="MDT Sim Controls.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Sim Controls.ctl"/>
			<Item Name="MDT Sim Link State.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Sim Link State.ctl"/>
			<Item Name="MDT Sim Motor State.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Sim Motor State.ctl"/>
			<Item Name="MDT Sim State.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Sim State.ctl"/>
			<Item Name="MDT Sim Supply.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Sim Supply.ctl"/>
			<Item Name="MDT Starter Result.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Starter Result.ctl"/>
			<Item Name="MDT Starter State.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Starter State.ctl"/>
			<Item Name="MDT Status.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Status.ctl"/>
			<Item Name="MDT Temperature Result.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Temperature Result.ctl"/>
			<Item Name="MDT Voltage Arrangement.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Voltage Arrangement.ctl"/>
			<Item Name="MDT Voltage Channel.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Voltage Channel.ctl"/>
			<Item Name="MDT Voltage Result.ctl" Type="VI" URL="../SubVIs/Typedefs/MDT Voltage Result.ctl"/>
		</Item>
		<Item Name="Main Dashboard.vi" Type="VI" URL="../Main/Main Dashboard.vi"/>
		<Item Name="Dependencies" Type="Dependencies"/>
		<Item Name="Build Specifications" Type="Build"/>
	</Item>
</Project>
